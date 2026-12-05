#!/usr/bin/env python3
"""Validate Jekyll blog posts and static image assets."""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime
import re
import subprocess
import sys
from pathlib import Path

MAX_IMAGE_BYTES = 2 * 1024 * 1024  # 2 MiB
DATE_FORMATS = (
    "%Y-%m-%d",
    "%Y-%m-%d %H:%M",
    "%Y-%m-%d %H:%M:%S",
    "%Y-%m-%d %H:%M:%S %z",
    "%Y-%m-%dT%H:%M:%S%z",
)


def is_valid_date(value: str) -> bool:
    for fmt in DATE_FORMATS:
        try:
            datetime.strptime(value, fmt)
            return True
        except ValueError:
            pass
    return False


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Check blog posts and image assets")
    parser.add_argument(
        "--tracked-only",
        action="store_true",
        help="Only check posts tracked by git",
    )
    return parser.parse_args()


def list_posts(repo: Path, tracked_only: bool) -> list[Path]:
    if not tracked_only:
        return sorted((repo / "_posts").glob("*.md"))

    result = subprocess.run(
        ["git", "ls-files", "-z", "_posts/*.md"],
        cwd=repo,
        check=True,
        capture_output=True,
    )
    paths = [
        repo / entry
        for entry in result.stdout.decode("utf-8").split("\0")
        if entry
    ]
    return sorted(paths)


def main() -> int:
    args = parse_args()
    repo = Path(__file__).resolve().parents[1]
    posts = list_posts(repo, args.tracked_only)

    errors: list[str] = []
    warnings: list[str] = []
    category_variants: dict[str, Counter[str]] = defaultdict(Counter)

    for post in posts:
        rel = post.relative_to(repo)
        if any(ch.isspace() for ch in post.name):
            errors.append(f"{rel}: filename contains whitespace")

        text = post.read_text(encoding="utf-8", errors="ignore")
        if not text.strip():
            errors.append(f"{rel}: post file is empty")
            continue

        fm_match = re.match(r"^---\s*\n(.*?)\n---(?:\s*\n|$)", text, re.S)
        if not fm_match:
            errors.append(f"{rel}: missing valid YAML front matter delimiters")
            continue

        fm = fm_match.group(1)
        if not re.search(r"^title:[ \t]*\S+", fm, re.M):
            errors.append(f"{rel}: missing non-empty 'title' in front matter")

        mod_match = re.search(r"^modified:[ \t]*(.+)$", fm, re.M)
        if mod_match:
            mod_val = mod_match.group(1).strip().strip("\"'")
            if mod_val and not is_valid_date(mod_val):
                errors.append(f"{rel}: invalid 'modified' date {mod_val!r}")

        cat_match = re.search(r"^category:[ \t]*(.+)$", fm, re.M)
        if cat_match:
            cat = cat_match.group(1).strip().strip("\"'")
            if cat:
                category_variants[cat.lower()][cat] += 1

    for lower_cat, variants in sorted(category_variants.items()):
        if len(variants) > 1:
            detail = ", ".join(f"{name!r} ({count})" for name, count in variants.most_common())
            warnings.append(f"category case inconsistency for '{lower_cat}': {detail}")

    images_dir = repo / "images"
    if images_dir.is_dir():
        for img in sorted(images_dir.rglob("*")):
            if img.is_file():
                size = img.stat().st_size
                if size > MAX_IMAGE_BYTES:
                    warnings.append(
                        f"{img.relative_to(repo)}: large image ({size / (1024 * 1024):.2f} MiB > 2 MiB)"
                    )

    for warn in warnings:
        print(f"WARNING: {warn}", file=sys.stderr)
    for err in errors:
        print(f"ERROR: {err}", file=sys.stderr)

    print(
        f"Checked {len(posts)} posts: {len(errors)} error(s), {len(warnings)} warning(s)."
    )
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
