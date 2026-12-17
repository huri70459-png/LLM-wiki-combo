"""Charts for the comparative review document.

Figure 1: grouped bar — code allocation of the Obsidian Shell vs Brain OS (OBA-ultimate)
Figure 2: radar — qualitative capability assessment of the four products

All data measured on disk (2026-12-17) via wc -l on the two working trees.
"""
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import os

OUT_DIR = "/home/z/my-project/scripts/review_doc/assets"
os.makedirs(OUT_DIR, exist_ok=True)

# CJK-capable font registration (labels are English; keep DejaVu as base)
for fp in [
    "/usr/share/fonts/truetype/chinese/NotoSansSC-Regular.ttf",
    "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
]:
    if os.path.exists(fp):
        try:
            matplotlib.fontManager.addfont(fp)
            plt.rcParams["font.sans-serif"] = ["Noto Sans SC", "DejaVu Sans"]
        except Exception:
            pass
        break
plt.rcParams["axes.unicode_minus"] = False

# Palette derived from DM-1 accent darkened for white pages: #1B6B7A
SERIES2 = ["#1B6B7A", "#8A5FA0"]          # 2-series: teal, muted violet
SERIES4 = ["#1B6B7A", "#8A5FA0", "#D4875A", "#B0524D"]  # 4-series
GRID = "#E0E0E0"
TEXT = "#333333"


def save_chart(fig, path, dpi=200):
    w, h = fig.get_size_inches()
    if abs(w - h) < 0.1:
        fig.savefig(path, dpi=dpi, bbox_inches="tight", pad_inches=0.3,
                    facecolor="white", edgecolor="none")
    else:
        fig.savefig(path, dpi=dpi, bbox_inches="tight", pad_inches=0.1,
                    facecolor="white", edgecolor="none")
    plt.close(fig)
    return path


# ---------------------------------------------------------------- Figure 1
# LOC measured 2026-12-17 with wc -l on both working trees.
categories = ["Engine / lib code", "Shell UI components", "API route handlers",
              "Mounted app HTML (27 apps)", "Verification suites"]
shell = [1579, 3268, 614, 4718, 0]
brain = [6785, 5289, 2538, 0, 2955]

fig, ax = plt.subplots(figsize=(10, 6))
x = np.arange(len(categories))
width = 0.38
b1 = ax.bar(x - width / 2, shell, width, label="Obsidian Shell (ours)", color=SERIES2[0], edgecolor="white")
b2 = ax.bar(x + width / 2, brain, width, label="Project Brain OS (OBA-ultimate)", color=SERIES2[1], edgecolor="white")
for bars in (b1, b2):
    for bar in bars:
        v = bar.get_height()
        ax.text(bar.get_x() + bar.get_width() / 2, v + 90, f"{int(v):,}",
                ha="center", va="bottom", fontsize=9, color=TEXT)
ax.set_xticks(x)
ax.set_xticklabels(categories, fontsize=9.5, color=TEXT)
ax.set_ylabel("Lines of code (wc -l, 2026-12-17)", fontsize=10, color=TEXT)
ax.set_ylim(0, 7600)
ax.legend(frameon=False, fontsize=10, loc="upper right")
ax.spines[["top", "right"]].set_visible(False)
ax.grid(axis="y", alpha=0.3, color=GRID)
save_chart(fig, os.path.join(OUT_DIR, "fig1_loc.png"))

# ---------------------------------------------------------------- Figure 2
dims = ["Authoring &\neditor UX", "AI modality\nbreadth", "Grounded answers\n& citations",
        "Trust &\nauditability", "Local-first\nstorage", "Extensibility",
        "Capture\npipeline", "Multi-format\nAI outputs"]
series = {
    "Obsidian Shell (ours)": [3.5, 5, 2, 1, 1, 3.5, 2, 3],
    "Project Brain OS": [2, 2.5, 3.5, 5, 4.5, 2, 5, 1],
    "Obsidian.md": [5, 1, 0, 1.5, 5, 5, 1.5, 1],
    "NotebookLM": [2, 4, 5, 3, 0.5, 0.5, 3.5, 5],
}

fig, ax = plt.subplots(figsize=(10, 10), subplot_kw=dict(polar=True))
n = len(dims)
angles = np.linspace(0, 2 * np.pi, n, endpoint=False).tolist()
angles += angles[:1]
for i, (name, values) in enumerate(series.items()):
    vals = values + values[:1]
    ax.plot(angles, vals, linewidth=2, label=name, color=SERIES4[i % len(SERIES4)])
    ax.fill(angles, vals, alpha=0.10, color=SERIES4[i % len(SERIES4)])
ax.set_xticks(angles[:-1])
ax.set_xticklabels(dims, fontsize=10, color=TEXT)
ax.tick_params(axis="x", pad=30)          # push axis labels away from the plot
ax.set_yticks([1, 2, 3, 4, 5])
ax.set_yticklabels(["1", "2", "3", "4", "5"], fontsize=8, color="#999999")
ax.set_ylim(0, 5)
ax.set_rlabel_position(12)                 # radial scale out of label traffic
# legend below the circle, 2 columns, fully outside the plot area
ax.legend(loc="upper center", bbox_to_anchor=(0.5, -0.20), ncol=2,
          frameon=False, fontsize=10)
save_chart(fig, os.path.join(OUT_DIR, "fig2_radar.png"))

print("charts done:", sorted(os.listdir(OUT_DIR)))
