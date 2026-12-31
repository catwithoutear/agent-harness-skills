# `@catwithoutear/agent-harness-skills`

Optional third-party and infrastructure skills pack for `@catwithoutear/agent-harness-core`.

All 21 skills in this package are declared with `"enabledByDefault": false` in `harness-skills.manifest.json` and are intended to be selectively projected through `@catwithoutear/agent-harness-core` (`harness-project`) rather than bulk-loaded into an agent's always-on prompt. `package.json` intentionally omits any `"pi"` entry or `"pi-package"` keyword for the same reason.

## Usage with `harness-project`

Project Core default assets plus selected skills from this pack:

```bash
harness-project \
  --target /path/to/repo \
  --clients codex,antigravity,dsh,pi,omp \
  --content rules,templates,skills,subagents \
  --skill-pack /path/to/agent-harness-skills \
  --pack-skills glab,glab-mr-description,glab-mr-discuss,redmine,environment-profile-vault
```

Project only a specific skill from this pack (for example, project-local `environment-profile-vault`):

```bash
harness-project \
  --target /path/to/repo \
  --scope project \
  --clients codex,antigravity,dsh,pi,omp \
  --content skills \
  --skill-pack /path/to/agent-harness-skills \
  --skills environment-profile-vault
```

## Included Skills (21)

| Skill ID | Audience | Description |
|---|---|---|
| `agent-browser` | `model` | Browser automation, snapshots, screenshots, and web checks via `agent-browser` CLI |
| `api-documentation-generator` | `model` | Generate or refresh API documentation from code |
| `archify` | `model` | Self-contained interactive HTML architecture/workflow/sequence/dataflow/lifecycle diagrams |
| `architecture-diagram` | `model` | Standalone dark-themed HTML/SVG architecture diagrams |
| `context7-auto-research` | `model` | Library/framework documentation lookup via Context7-style research |
| `cpp-good-taste` | `model` | C++ design taste, ownership, lifetime, API boundary, and maintainability review |
| `defuddle` | `model` | Clean Markdown and metadata extraction from web pages via Defuddle CLI |
| `environment-profile-vault` | `model` | Local private environment profile store and redacted `run` injection |
| `find-skills` | `user` | Discover, compare, or install skills (`disable-model-invocation: true`, `agents/openai.yaml`) |
| `glab` | `model` | GitLab MRs, issues, CI pipelines, repos, and API operations via `glab` |
| `glab-mr-description` | `model` | Draft, simplify, or update GitLab MR descriptions from diffs and test evidence |
| `glab-mr-discuss` | `model` | Post GitLab MR discussions, inline diff notes, and suggestion blocks via `glab api` |
| `markitdown` | `model` | Convert office files, PDFs, images, HTML, and URLs to Markdown |
| `mermaid-diagrams` | `model` | Create, edit, and render Mermaid diagrams |
| `obsidian-bases` | `model` | Create or edit Obsidian Bases (`.base`) files |
| `obsidian-cli` | `model` | Operate an Obsidian vault through CLI commands |
| `obsidian-markdown` | `model` | Author Obsidian-flavored Markdown (wikilinks, embeds, callouts, properties) |
| `pve-vm-operations` | `model` | Operate Proxmox VE QEMU VMs through the REST API |
| `redmine` | `model` | Query or update Redmine issues, wiki pages, time entries, and attachments |
| `repomix-explorer` | `model` | High-level local or remote GitHub repository exploration via Repomix CLI |
| `teach` | `user` | Persistent teaching workspace (`disable-model-invocation: true`, `agents/openai.yaml`) |

## Verification

```bash
npm test
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p 'test_*.py'
npm pack --dry-run
```
