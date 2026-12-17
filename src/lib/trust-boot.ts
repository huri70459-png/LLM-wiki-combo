// Obsidian Shell — Phase 0 Trust substrate (blueprint v1.2 §9.2): boot hook.
//
// Runs once per server process, on the first page render (root layout) and on
// the first /api/jobs request:
//   1. replay the audit JSONL dead-drop into the DB (never-throw)
//   2. reclaim job leases held by a crashed previous process
//   3. start the in-process job worker
//   4. Phase 1 (§9.3): full vault boot reconciliation (<5 s for 1,000 notes)
//      then start the chokidar file watcher (500 ms debounce)
//   5. record a system.boot audit event
//
// Lives in the layout/ops-route layer rather than src/instrumentation.ts:
// the dev-server's /instrumentation entry builds for every runtime and cannot
// resolve node builtins in this Next 16 setup, while root-layout server
// components run in the plain nodejs runtime where the trust modules work.
// Everything is wrapped: the trust layer must never wedge the boot.

import { reconcileAuditDeadDrop, recordAudit } from "./audit";
import { requeueStaleJobs } from "./jobs";
import { startJobWorker } from "./job-worker";
import { bootVaultReconcile, startVaultWatcher } from "./vault";

export interface TrustBootReport {
  ok: boolean;
  deadDropReplayed: number;
  staleLeasesReclaimed: number;
  vaultNotes: number;
  vaultDurationMs: number;
  vaultConflicts: number;
}

const globalForBoot = globalThis as unknown as {
  __trustBootPromise?: Promise<TrustBootReport>;
};

/** Once-per-process boot. Safe to call from every layout render and route. */
export function ensureTrustBoot(): Promise<TrustBootReport> {
  if (!globalForBoot.__trustBootPromise) {
    globalForBoot.__trustBootPromise = boot().catch((err) => {
      // reset so a later call can retry after a catastrophic failure
      globalForBoot.__trustBootPromise = undefined;
      console.warn(
        "[trust] boot failed (non-fatal, will retry on next call):",
        err instanceof Error ? err.message : err
      );
      return {
        ok: false,
        deadDropReplayed: 0,
        staleLeasesReclaimed: 0,
        vaultNotes: 0,
        vaultDurationMs: 0,
        vaultConflicts: 0,
      };
    });
  }
  return globalForBoot.__trustBootPromise;
}

async function boot(): Promise<TrustBootReport> {
  let vault = { notes: 0, durationMs: 0, conflicts: 0 };
  try {
    const reconciled = await reconcileAuditDeadDrop();
    const reclaimed = await requeueStaleJobs();
    startJobWorker();
    // Phase 1: mirror the vault to disk before watching, so the initial state
    // is settled and the watcher only sees live external edits.
    const vaultReport = await bootVaultReconcile();
    vault = {
      notes: vaultReport.notes,
      durationMs: vaultReport.durationMs,
      conflicts: vaultReport.conflicts,
    };
    await startVaultWatcher();
    await recordAudit({
      action: "system.boot",
      entityType: "system",
      details: {
        deadDropReplayed: reconciled.replayed,
        deadDropRotated: reconciled.rotated,
        staleLeasesReclaimed: reclaimed,
        vaultNotes: vault.notes,
        vaultConflicts: vault.conflicts,
        vaultDurationMs: vault.durationMs,
        bootedAt: new Date().toISOString(),
      },
    });
    console.log(
      `[trust] boot ok: dead-drop replayed=${reconciled.replayed}, stale leases reclaimed=${reclaimed}, vault ${vault.notes} notes in ${vault.durationMs} ms (${vault.conflicts} conflicts)`
    );
    return {
      ok: true,
      deadDropReplayed: reconciled.replayed,
      staleLeasesReclaimed: reclaimed,
      vaultNotes: vault.notes,
      vaultDurationMs: vault.durationMs,
      vaultConflicts: vault.conflicts,
    };
  } catch (err) {
    console.warn(
      "[trust] boot reconciliation skipped (non-fatal):",
      err instanceof Error ? err.message : err
    );
    return {
      ok: false,
      deadDropReplayed: 0,
      staleLeasesReclaimed: 0,
      vaultNotes: vault.notes,
      vaultDurationMs: vault.durationMs,
      vaultConflicts: vault.conflicts,
    };
  }
}
