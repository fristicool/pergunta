# @pergunta/cli

Git-first forms-as-code workflow and CI fixture testing for Pergunta.

```bash
export PERGUNTA_URL="https://pergunta.eu"
export PERGUNTA_TOKEN="pg_live_..."

# Pull forms into ./pergunta-forms/<slug>/ (form.json, client.js, server.js, fixtures.json)
pergunta pull

# Validate syntax & run fixtures in CI (remote dry-run when PERGUNTA_TOKEN is set)
pergunta test

# Push local changes and optionally promote to the live production snapshot
pergunta push --publish
```
