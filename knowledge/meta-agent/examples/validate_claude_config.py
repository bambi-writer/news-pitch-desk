"""Validate .claude/agents/*.md and .claude/skills/*/SKILL.md frontmatter against the Claude Code docs
and this project's conventions. Run from the repo root:  python3 knowledge/meta-agent/examples/validate_claude_config.py
Optionally pass extra agent/skill files to check (e.g. the examples in this folder)."""
import pathlib, sys, yaml

ROOT = pathlib.Path(__file__).resolve().parents[3]
COLORS = {"red", "blue", "green", "yellow", "purple", "orange", "pink", "cyan"}
MODELS = {"sonnet", "opus", "haiku", "fable", "inherit"}
AGENT_FIELDS = {"name", "description", "tools", "disallowedTools", "model", "permissionMode", "maxTurns", "skills",
                "mcpServers", "hooks", "memory", "background", "omitClaudeMd", "effort", "isolation", "color",
                "initialPrompt", "autoCompactWindow", "experimental", "personality"}  # personality = our doc-only field

def front(path):
    text = path.read_text()
    assert text.startswith("---\n"), f"{path}: no frontmatter"
    fm, body = text[4:].split("\n---\n", 1)
    return yaml.safe_load(fm), body

def check_agent(p, skill_names, errors):
    fm, body = front(p)
    for req in ("name", "description"):
        if not fm.get(req): errors.append(f"{p.name}: missing {req}")
    if ":" in str(fm.get("name", "")): errors.append(f"{p.name}: name contains ':'")
    for k in fm:
        if k not in AGENT_FIELDS: errors.append(f"{p.name}: unknown field {k!r} (typo? camelCase?)")
    m = fm.get("model")
    if m and m not in MODELS and not str(m).startswith("claude-"): errors.append(f"{p.name}: bad model {m}")
    if fm.get("color") and fm["color"] not in COLORS: errors.append(f"{p.name}: bad color {fm['color']}")
    if fm.get("omitClaudeMd"): errors.append(f"{p.name}: must not omit CLAUDE.md (project rules live there)")
    skills = fm.get("skills") or []
    if len(set(skills)) > 32: errors.append(f"{p.name}: more than 32 skills (only 32 preload)")
    for s in skills:
        if skill_names is not None and s not in skill_names: errors.append(f"{p.name}: skill {s!r} not found")
    tools = fm.get("tools") or ""
    tools = [t.strip() for t in (tools if isinstance(tools, list) else tools.split(","))]
    if "Agent" in tools and fm.get("name") != "orchestrator": errors.append(f"{p.name}: only the orchestrator may have Agent")
    if p.parent.name == "agents" and "## Before you answer" not in body: errors.append(f"{p.name}: missing '## Before you answer'")
    return fm

def check_skill(p, errors, preloadable):
    fm, body = front(p)
    if not fm.get("description"): errors.append(f"{p}: missing description")
    if len(str(fm.get("description", "")) + str(fm.get("when_to_use", ""))) > 1536: errors.append(f"{p}: description+when_to_use > 1536 chars")
    if len(p.read_text().splitlines()) > 500: errors.append(f"{p}: SKILL.md over 500 lines")
    if fm.get("disable-model-invocation") and p.parent.name in preloadable: errors.append(f"{p}: preloaded skill can't disable model invocation")
    return fm

def main(extra):
    errors = []
    skill_files = sorted((ROOT / ".claude/skills").glob("*/SKILL.md"))
    skill_names = {p.parent.name for p in skill_files}
    agents = sorted((ROOT / ".claude/agents").glob("*.md"))
    preloaded = set()
    for p in agents:
        preloaded |= set(check_agent(p, skill_names, errors).get("skills") or [])
    for p in skill_files: check_skill(p, errors, preloaded)
    for x in extra:
        x = pathlib.Path(x)
        (check_skill(x, errors, set()) if x.name == "SKILL.md" else check_agent(x, None, errors))
    for e in errors: print("ERROR", e)
    print(f"checked {len(agents)} agents, {len(skill_files)} skills, {len(extra)} extra files: {len(errors)} errors")
    return 1 if errors else 0

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
