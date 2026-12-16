#!/usr/bin/env python3
"""
Analyze and apply Gradle gradle.properties version updates based on
io.github.ben-manes.versions JSON reports (build/dependencyUpdates/report.json).

Subcommands:
  analyze  Parse Pass 1 (minor/patch) and Pass 2 (all/major) JSON reports,
           map outdated dependencies and Gradle plugins back to keys in
           gradle.properties (via build.gradle & settings.gradle), apply ignore
           rules, and output structured JSON (plus rendered Markdown bodies).
  apply    Surgically update one or more keys in gradle.properties while
           preserving comments, ordering, and line endings.
"""

from __future__ import annotations

import argparse
import fnmatch
import json
import re
import sys
from pathlib import Path
from typing import Any

ALWAYS_IGNORED_PROPERTIES = {
    "rootProject.name",
    "profile",
    "type",
    "newVersion",
    "systemProp.ASSIMBLY_ENV",
    "liquibaseTaskPrefix",
    "org.gradle.jvmargs",
    "org.gradle.daemon",
}

ALWAYS_IGNORED_COORDS = [
    "org.assimbly:*",
]

# Spring Boot BOM property overrides in gradle.properties that are not referenced
# directly with ${...} inside build.gradle.
SPRING_BOOT_PROPERTY_OVERRIDES: dict[str, list[str]] = {
    "groovy.version": [
        "org.apache.groovy:groovy",
        "org.apache.groovy:groovy-bom",
    ],
}

PRERELEASE_RE = re.compile(
    r"(?i)(?:^|[._-])(alpha|beta|rc|cr|milestone|preview|snapshot|ea|m\d+|b\d+)(?:[._\d-]|$)"
)
CALVER_8_RE = re.compile(r"^\d{8}$")
LEADING_NUMERIC_RE = re.compile(r"^v?(\d+(?:\.\d+)*)")
JRE_SUFFIX_RE = re.compile(r"(?i)\.jre(\d+)$")

# Matches e.g.:
#   implementation "com.mattbertolini:liquibase-slf4j:${liquibase_slf4j_version}"
#   mavenBom "tools.jackson:jackson-bom:${jackson_bom_version}"
#   classpath("org.springframework.boot:spring-boot-starter-liquibase:${spring_boot_version}")
GRADLE_DEP_PROP_RE = re.compile(
    r"""["']([A-Za-z0-9_.-]+):([A-Za-z0-9_.-]+):\$\{([A-Za-z0-9_.-]+)\}["']"""
)

# Matches settings.gradle pluginManagement entries:
#   id 'com.google.cloud.tools.jib' version "${jib_plugin_version}"
GRADLE_PLUGIN_PROP_RE = re.compile(
    r"""id\s*\(?\s*["']([A-Za-z0-9_.-]+)["']\s*\)?\s+version\s*\(?\s*["']\$\{([A-Za-z0-9_.-]+)\}["']\s*\)?"""
)


def load_ignore_list(ignore_file: Path | None) -> list[str]:
    if ignore_file is None or not ignore_file.exists():
        return []
    entries: list[str] = []
    for raw_line in ignore_file.read_text(encoding="utf-8").splitlines():
        line = raw_line.split("#", 1)[0].strip()
        if not line or line == "ignore:" or line == "ignore: []":
            continue
        if line.startswith("- "):
            item = line[2:].strip().strip("'\"")
            if item:
                entries.append(item)
    return entries


def is_prerelease(version: str) -> bool:
    return bool(PRERELEASE_RE.search(version))


def parse_numeric_tuple(version: str) -> list[int] | None:
    m = LEADING_NUMERIC_RE.match(version.strip())
    if not m:
        return None
    return [int(part) for part in m.group(1).split(".")]


def compare_versions_key(version: str) -> tuple[int, tuple[int, ...], str]:
    if CALVER_8_RE.match(version):
        return (1, (int(version),), version)
    nums = parse_numeric_tuple(version)
    if nums is not None:
        return (2, tuple(nums), version)
    return (0, (), version)


def classify_update(current: str, candidate: str) -> str:
    cur = current.strip()
    cand = candidate.strip()
    if not cur or not cand or cur == cand:
        return "skip"
    if is_prerelease(cand):
        return "skip"

    cur_jre = JRE_SUFFIX_RE.search(cur)
    cand_jre = JRE_SUFFIX_RE.search(cand)
    if cur_jre and cand_jre and int(cand_jre.group(1)) < int(cur_jre.group(1)):
        return "skip"

    if CALVER_8_RE.match(cur) and CALVER_8_RE.match(cand):
        return "minor" if int(cand) > int(cur) else "skip"

    cur_nums = parse_numeric_tuple(cur)
    cand_nums = parse_numeric_tuple(cand)
    if not cur_nums or not cand_nums:
        return "skip"

    max_len = max(len(cur_nums), len(cand_nums), 3)
    cur_pad = cur_nums + [0] * (max_len - len(cur_nums))
    cand_pad = cand_nums + [0] * (max_len - len(cand_nums))

    if cand_pad[0] < cur_pad[0]:
        return "skip"
    if cand_pad[0] > cur_pad[0]:
        return "major"

    if cand_pad[1] < cur_pad[1]:
        return "skip"
    if cand_pad[1] > cur_pad[1]:
        return "minor"

    for c_seg, n_seg in zip(cur_pad[2:], cand_pad[2:]):
        if n_seg < c_seg:
            return "skip"
        if n_seg > c_seg:
            return "patch"

    if is_prerelease(cur) and not is_prerelease(cand):
        return "patch"

    return "skip"


def parse_gradle_properties(props_path: Path) -> dict[str, str]:
    props: dict[str, str] = {}
    for raw_line in props_path.read_text(encoding="utf-8").splitlines():
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#") or stripped.startswith("!"):
            continue
        if "=" not in stripped:
            continue
        key, val = stripped.split("=", 1)
        props[key.strip()] = val.strip()
    return props


def strip_groovy_line_comments(text: str) -> str:
    """Remove // comments (outside strings) and /* ... */ block comments."""
    no_blocks = re.sub(r"/\*.*?\*/", "", text, flags=re.DOTALL)
    cleaned_lines: list[str] = []
    for line in no_blocks.splitlines():
        if line.lstrip().startswith("//"):
            continue
        cleaned_lines.append(line)
    return "\n".join(cleaned_lines)


def build_gradle_property_map(
    props_path: Path, build_gradle: Path, settings_gradle: Path
) -> tuple[dict[str, str], dict[str, set[str]], dict[str, set[str]], dict[str, set[str]]]:
    """
    Returns:
      properties: key -> current_value (from gradle.properties)
      coord_to_props: "group:name" -> set(property_key)
      prop_to_coords: property_key -> set("group:name")
      prop_to_plugins: property_key -> set(plugin_id)
    """
    properties = parse_gradle_properties(props_path)
    coord_to_props: dict[str, set[str]] = {}
    prop_to_coords: dict[str, set[str]] = {}
    prop_to_plugins: dict[str, set[str]] = {}

    if build_gradle.exists():
        build_text = strip_groovy_line_comments(build_gradle.read_text(encoding="utf-8"))
        for m in GRADLE_DEP_PROP_RE.finditer(build_text):
            group, name, prop_key = m.group(1), m.group(2), m.group(3)
            if prop_key not in properties:
                continue
            coord = f"{group}:{name}"
            coord_to_props.setdefault(coord, set()).add(prop_key)
            prop_to_coords.setdefault(prop_key, set()).add(coord)

    if settings_gradle.exists():
        settings_text = strip_groovy_line_comments(settings_gradle.read_text(encoding="utf-8"))
        for m in GRADLE_PLUGIN_PROP_RE.finditer(settings_text):
            plugin_id, prop_key = m.group(1), m.group(2)
            if prop_key not in properties:
                continue
            marker_coord = f"{plugin_id}:{plugin_id}.gradle.plugin"
            coord_to_props.setdefault(marker_coord, set()).add(prop_key)
            prop_to_coords.setdefault(prop_key, set()).add(marker_coord)
            prop_to_plugins.setdefault(prop_key, set()).add(plugin_id)

    for prop_key, override_coords in SPRING_BOOT_PROPERTY_OVERRIDES.items():
        if prop_key in properties:
            for coord in override_coords:
                coord_to_props.setdefault(coord, set()).add(prop_key)
                prop_to_coords.setdefault(prop_key, set()).add(coord)

    return properties, coord_to_props, prop_to_coords, prop_to_plugins


def parse_ben_manes_report(report_path: Path) -> dict[str, tuple[str, str]]:
    """
    Parse build/dependencyUpdates/report.json produced by io.github.ben-manes.versions.
    Returns: "group:name" -> (current_version, available_version)
    """
    if not report_path.exists():
        return {}
    data = json.loads(report_path.read_text(encoding="utf-8"))
    deps = data.get("outdated", {}).get("dependencies", [])
    updates: dict[str, tuple[str, str]] = {}
    for dep in deps:
        group = dep.get("group")
        name = dep.get("name")
        cur = dep.get("version")
        avail_obj = dep.get("available") or {}
        cand = avail_obj.get("release") or avail_obj.get("milestone")
        if not group or not name or not cur or not cand:
            continue
        updates[f"{group}:{name}"] = (str(cur), str(cand))
    return updates


def find_ignore_match(
    prop_key: str,
    coords: set[str],
    plugin_ids: set[str],
    ignore_entries: list[str],
) -> str | None:
    if prop_key in ALWAYS_IGNORED_PROPERTIES:
        return f"built-in:{prop_key}"

    for coord in coords:
        for pat in ALWAYS_IGNORED_COORDS:
            if fnmatch.fnmatch(coord, pat):
                return f"built-in:{pat}"

    for rule in ignore_entries:
        if rule == prop_key or fnmatch.fnmatch(prop_key, rule):
            return rule
        for plugin_id in plugin_ids:
            if rule == plugin_id or fnmatch.fnmatch(plugin_id, rule):
                return rule
        for coord in coords:
            if rule == coord or fnmatch.fnmatch(coord, rule):
                return rule
    return None


def sanitize_branch_segment(name: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]", "-", name)


def build_minor_patch_pr_body(
    updates: list[dict[str, Any]], ignored: list[dict[str, Any]], target_branch: str
) -> str:
    lines = [
        f"Automated weekly patch and minor Gradle dependency updates targeting `{target_branch}`.",
        "",
        "| Property (`gradle.properties`) | Artifacts / Plugins | Current | New | Type |",
        "| --- | --- | --- | --- | --- |",
    ]
    for item in updates:
        arts = ", ".join(f"`{a}`" for a in item["artifacts"])
        lines.append(
            f"| `{item['property']}` | {arts} | `{item['current']}` | `{item['target']}` | {item['update_type']} |"
        )
    if ignored:
        lines.extend(
            [
                "",
                "<details>",
                f"<summary>Ignored updates ({len(ignored)})</summary>",
                "",
                "| Property | Current | Available | Ignored By |",
                "| --- | --- | --- | --- |",
            ]
        )
        for item in ignored:
            lines.append(
                f"| `{item['property']}` | `{item['current']}` | `{item['target']}` | `{item['matched_rule']}` |"
            )
        lines.extend(["", "</details>"])
    lines.extend(
        [
            "",
            "This PR is verified with `./gradlew check -x webapp` and merged automatically when green.",
            "To pin a dependency or plugin, add its property key, plugin ID, or `group:artifact` to `.github/dependency-updates-ignore.yml`.",
        ]
    )
    return "\n".join(lines)


def build_major_pr_body(item: dict[str, Any], target_branch: str) -> str:
    arts = "\n".join(f"- `{a}`" for a in item["artifacts"])
    return "\n".join(
        [
            f"Major dependency upgrade detected during the weekly Monday check targeting `{target_branch}`.",
            "",
            "| Property (`gradle.properties`) | Current | New |",
            "| --- | --- | --- |",
            f"| `{item['property']}` | `{item['current']}` | `{item['target']}` |",
            "",
            "**Affected artifact(s) / plugin(s):**",
            arts,
            "",
            "Major upgrades are **never auto-merged**. Please review release notes, verify CI test results on this PR, and merge when ready.",
            "",
            f"> To temporarily ignore this dependency, add `- {item['property']}` to `.github/dependency-updates-ignore.yml`.",
        ]
    )


def build_summary_markdown(
    minor_patch: list[dict[str, Any]],
    major: list[dict[str, Any]],
    ignored: list[dict[str, Any]],
    unmapped: list[dict[str, Any]],
    target_branch: str,
    dry_run: bool,
) -> str:
    mode = " (DRY RUN)" if dry_run else ""
    lines = [f"## Gradle Dependency Update Analysis (`{target_branch}`){mode}", ""]

    lines.append(f"### Patch & Minor Updates ({len(minor_patch)})")
    if minor_patch:
        lines.extend(
            [
                "| Property | Current | New | Type | Artifacts / Plugins |",
                "| --- | --- | --- | --- | --- |",
            ]
        )
        for item in minor_patch:
            arts = ", ".join(f"`{a}`" for a in item["artifacts"])
            lines.append(
                f"| `{item['property']}` | `{item['current']}` | `{item['target']}` | {item['update_type']} | {arts} |"
            )
    else:
        lines.append("_No patch or minor updates available._")

    lines.extend(["", f"### Major Updates ({len(major)})"])
    if major:
        lines.extend(
            [
                "| Property | Current | New | Artifacts / Plugins |",
                "| --- | --- | --- | --- |",
            ]
        )
        for item in major:
            arts = ", ".join(f"`{a}`" for a in item["artifacts"])
            lines.append(
                f"| `{item['property']}` | `{item['current']}` | `{item['target']}` | {arts} |"
            )
    else:
        lines.append("_No major updates available._")

    if ignored:
        lines.extend(["", f"### Ignored ({len(ignored)})"])
        lines.extend(
            [
                "| Property | Current | Available | Rule |",
                "| --- | --- | --- | --- |",
            ]
        )
        for item in ignored:
            lines.append(
                f"| `{item['property']}` | `{item['current']}` | `{item['target']}` | `{item['matched_rule']}` |"
            )

    if unmapped:
        lines.extend(
            [
                "",
                "<details>",
                f"<summary>Skipped unmapped / BOM-managed dependencies ({len(unmapped)})</summary>",
                "",
                "| Coordinate | Current | Available |",
                "| --- | --- | --- |",
            ]
        )
        for item in unmapped:
            lines.append(
                f"| `{item['coordinate']}` | `{item['current']}` | `{item['target']}` |"
            )
        lines.extend(["", "</details>"])

    return "\n".join(lines)


def aggregate_property_updates(
    raw_updates: dict[str, tuple[str, str]],
    properties: dict[str, str],
    coord_to_props: dict[str, set[str]],
    prop_to_coords: dict[str, set[str]],
    prop_to_plugins: dict[str, set[str]],
    ignore_entries: list[str],
    allowed_types: set[str],
) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]], list[dict[str, Any]]]:
    per_prop_candidates: dict[str, list[tuple[str, str, str]]] = {}
    unmapped: list[dict[str, Any]] = []

    for coord, (cur_v, cand_v) in sorted(raw_updates.items()):
        props = coord_to_props.get(coord)
        if not props:
            if any(fnmatch.fnmatch(coord, pat) for pat in ALWAYS_IGNORED_COORDS):
                continue
            unmapped.append({"coordinate": coord, "current": cur_v, "target": cand_v})
            continue
        for prop_key in sorted(props):
            per_prop_candidates.setdefault(prop_key, []).append((coord, cur_v, cand_v))

    selected: list[dict[str, Any]] = []
    ignored: dict[str, dict[str, Any]] = {}

    for prop_key in sorted(per_prop_candidates.keys()):
        current_prop_val = properties[prop_key]
        all_coords = prop_to_coords.get(prop_key, set())
        plugin_ids = prop_to_plugins.get(prop_key, set())
        entries = per_prop_candidates[prop_key]

        valid_candidates: list[tuple[str, str]] = []
        for _coord, _cur_v, cand_v in entries:
            kind = classify_update(current_prop_val, cand_v)
            if kind in allowed_types:
                valid_candidates.append((cand_v, kind))

        if not valid_candidates:
            continue

        best_target, best_kind = min(
            valid_candidates, key=lambda pair: compare_versions_key(pair[0])
        )

        matched_rule = find_ignore_match(prop_key, all_coords, plugin_ids, ignore_entries)
        if matched_rule is not None:
            ignored[prop_key] = {
                "property": prop_key,
                "current": current_prop_val,
                "target": best_target,
                "matched_rule": matched_rule,
                "artifacts": sorted(all_coords),
            }
            continue

        selected.append(
            {
                "property": prop_key,
                "current": current_prop_val,
                "target": best_target,
                "update_type": best_kind,
                "artifacts": sorted(all_coords),
            }
        )

    return selected, ignored, unmapped


def cmd_analyze(args: argparse.Namespace) -> int:
    props_path = Path(args.properties)
    build_gradle = Path(args.build_gradle)
    settings_gradle = Path(args.settings_gradle)
    ignore_entries = load_ignore_list(Path(args.ignore) if args.ignore else None)

    properties, coord_to_props, prop_to_coords, prop_to_plugins = build_gradle_property_map(
        props_path, build_gradle, settings_gradle
    )

    minor_raw = parse_ben_manes_report(Path(args.minor_report)) if args.minor_report else {}
    all_raw = parse_ben_manes_report(Path(args.all_report)) if args.all_report else {}

    minor_patch, ignored_minor, unmapped_minor = aggregate_property_updates(
        minor_raw,
        properties,
        coord_to_props,
        prop_to_coords,
        prop_to_plugins,
        ignore_entries,
        allowed_types={"minor", "patch"},
    )
    major, ignored_major, unmapped_all = aggregate_property_updates(
        all_raw,
        properties,
        coord_to_props,
        prop_to_coords,
        prop_to_plugins,
        ignore_entries,
        allowed_types={"major"},
    )

    ignored_merged = {**ignored_minor, **ignored_major}
    ignored_list = [ignored_merged[k] for k in sorted(ignored_merged.keys())]

    unmapped_seen: dict[str, dict[str, Any]] = {}
    for item in unmapped_minor + unmapped_all:
        unmapped_seen[item["coordinate"]] = item
    unmapped_list = [unmapped_seen[k] for k in sorted(unmapped_seen.keys())]

    branch_slug = sanitize_branch_segment(args.target_branch)
    for item in major:
        prop_slug = sanitize_branch_segment(item["property"])
        item["pr_branch"] = f"deps/major/{branch_slug}/{prop_slug}"
        item["pr_title"] = (
            f"chore(deps): major update {item['property']} from {item['current']} to {item['target']}"
        )
        item["pr_body"] = build_major_pr_body(item, args.target_branch)

    result = {
        "target_branch": args.target_branch,
        "minor_patch": minor_patch,
        "major": major,
        "ignored": ignored_list,
        "unmapped": unmapped_list,
        "minor_patch_pr_branch": f"deps/minor-patch-{branch_slug}",
        "minor_patch_pr_title": f"chore(deps): update patch and minor dependencies ({args.target_branch})",
        "minor_patch_pr_body": build_minor_patch_pr_body(
            minor_patch, ignored_list, args.target_branch
        ),
        "summary_markdown": build_summary_markdown(
            minor_patch,
            major,
            ignored_list,
            unmapped_list,
            args.target_branch,
            args.dry_run,
        ),
    }

    output_text = json.dumps(result, indent=2)
    if args.output:
        out_path = Path(args.output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(output_text + "\n", encoding="utf-8")
    else:
        print(output_text)
    return 0


def apply_gradle_properties_updates(props_path: Path, updates: dict[str, str]) -> list[str]:
    """
    Surgically update key=value lines in gradle.properties while preserving
    comments, ordering, and original line endings (CRLF or LF).
    """
    raw_bytes = props_path.read_bytes()
    text = raw_bytes.decode("utf-8")
    lines = text.splitlines(keepends=True)

    remaining = dict(updates)
    changed: list[str] = []
    new_lines: list[str] = []

    for line in lines:
        line_ending = ""
        if line.endswith("\r\n"):
            body, line_ending = line[:-2], "\r\n"
        elif line.endswith("\n"):
            body, line_ending = line[:-1], "\n"
        else:
            body = line

        stripped = body.strip()
        if not stripped or stripped.startswith("#") or stripped.startswith("!") or "=" not in body:
            new_lines.append(line)
            continue

        key_part, old_val = body.split("=", 1)
        key = key_part.strip()
        if key in remaining:
            new_val = remaining.pop(key)
            if old_val.strip() != new_val:
                new_lines.append(f"{key_part}={new_val}{line_ending}")
                changed.append(f"{key}: {old_val.strip()} -> {new_val}")
            else:
                new_lines.append(line)
        else:
            new_lines.append(line)

    if remaining:
        missing = ", ".join(sorted(remaining.keys()))
        raise ValueError(f"Property key(s) not found in {props_path}: {missing}")

    if changed:
        props_path.write_bytes("".join(new_lines).encode("utf-8"))

    return changed


def cmd_apply(args: argparse.Namespace) -> int:
    props_path = Path(args.properties)
    updates: dict[str, str] = {}

    if args.from_json:
        data = json.loads(Path(args.from_json).read_text(encoding="utf-8"))
        for item in data.get(args.section, []):
            updates[item["property"]] = item["target"]

    for kv in args.set_prop or []:
        if "=" not in kv:
            raise ValueError(f"Invalid --set argument (expected key=version): {kv}")
        k, v = kv.split("=", 1)
        updates[k.strip()] = v.strip()

    changed = apply_gradle_properties_updates(props_path, updates)
    for line in changed:
        print(line)
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Gradle gradle.properties dependency updater")
    sub = parser.add_subparsers(dest="command", required=True)

    p_analyze = sub.add_parser("analyze", help="Analyze ben-manes/versions JSON reports")
    p_analyze.add_argument("--properties", default="gradle.properties")
    p_analyze.add_argument("--build-gradle", default="build.gradle")
    p_analyze.add_argument("--settings-gradle", default="settings.gradle")
    p_analyze.add_argument("--minor-report", help="Pass 1 report.json (allowMajorUpdates=false)")
    p_analyze.add_argument("--all-report", help="Pass 2 report.json (all updates)")
    p_analyze.add_argument("--ignore", default=".github/dependency-updates-ignore.yml")
    p_analyze.add_argument("--target-branch", default="next-app")
    p_analyze.add_argument("--dry-run", action="store_true")
    p_analyze.add_argument("--output", help="Write JSON output to file")
    p_analyze.set_defaults(func=cmd_analyze)

    p_apply = sub.add_parser("apply", help="Apply property updates to gradle.properties")
    p_apply.add_argument("--properties", default="gradle.properties")
    p_apply.add_argument("--from-json", help="Analysis JSON file")
    p_apply.add_argument("--section", default="minor_patch", choices=["minor_patch", "major"])
    p_apply.add_argument("--set", dest="set_prop", action="append", help="Set key=version")
    p_apply.set_defaults(func=cmd_apply)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
