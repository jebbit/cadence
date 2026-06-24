---
description: Cadence — check external integration status and walk through setup conversationally
allowed-tools: mcp__cadence__*
---

Help the user configure (or verify) Cadence's external integrations. Drive
the whole setup inside this conversation — don't ask the user to edit files
or re-register the MCP server.

1. Call `cadence_status`. Inspect the response.

2. Summarize the status tersely. One line per source:
   - `✓ GitHub` if `sources.github.configured` is true.
   - `✗ GitHub — <first missing item>` otherwise.
   - Same for Jira.

3. For each `configured: false` source, walk the user through fixing it.

   **GitHub** can't be configured from inside Cadence — it relies on the
   user's local `gh` CLI. Print the exact next steps:
   - If `missing` mentions installing gh: tell them to run
     `brew install gh` (or visit https://cli.github.com) then come back.
   - If `missing` mentions authenticating: tell them to run
     `gh auth login` then come back.

   **Jira** can be configured two ways. Present both and let the user pick:

   **Option A (recommended) — env vars.** The token never goes through chat
   and isn't stored in your Claude Code transcript. Tell the user to add
   these to their shell rc (`~/.zshrc`, `~/.bashrc`, etc.) and restart their
   shell:
   ```
   export CADENCE_JIRA_BASE_URL="https://your-org.atlassian.net"
   export CADENCE_JIRA_EMAIL="you@example.com"
   export CADENCE_JIRA_TOKEN="<token from https://id.atlassian.com/manage-profile/security/api-tokens>"
   ```
   Then re-run `/cadence-setup` to verify.

   **Option B — paste here.** Faster but the token will be in this chat
   transcript. Only do this if you're comfortable with that. Ask for, in
   this order:
   1. their Atlassian site URL (e.g. `https://your-org.atlassian.net`),
   2. their Atlassian email,
   3. an API token from
      <https://id.atlassian.com/manage-profile/security/api-tokens>.

   Once you have all three, call `cadence_set_jira_credentials` with them.
   Confirm tersely: "Saved — Jira's wired up. Try `/cadence-plan-today`." If the
   response includes `warnings`, surface them.

4. If the response had `notes` (e.g. the Slack composition note), pass them
   through verbatim at the end.

5. Ask about proactivity and sprint filtering (even if integrations are already
   configured — these are behavioural preferences):

   - **Proactivity level.** Ask: "How proactive should Cadence be about surfacing
     Slack/Gmail/Calendar items? off / low / medium / high (default medium)."
     Write the answer with `cadence_set_nudge_level({ level })`.
   - **Jira sprint filter.** Mention current state and offer to toggle: Cadence
     filters Jira to the active sprint by default. To change it, call
     `cadence_set_jira_credentials` with `active_sprint_only` set accordingly.

6. Cadence also benefits from Gmail / Calendar context for cross-referencing
   today's tasks against recent emails and meetings. If the user wants that,
   point them at a Google MCP — e.g.:

   ```
   claude mcp add gmail --scope user -- npx -y @modelcontextprotocol/server-gmail
   ```

   (Substitute whichever Google MCP they prefer — Cadence doesn't care which.)
   Once a Google or Slack MCP is loaded, Cadence's proactive snippet will
   teach the agent to cross-reference recent items against planned tasks and
   call `cadence_record_cross_reference` for matches. Mention this once;
   don't push.

Style guidance:
- Keep output compact. The user is here to fix things, not read.
- Don't paraphrase the `missing` strings — they're written to be
  copy-pasteable.
- If a source is already configured, don't ask "anything else?" — just say
  what was done and stop.
- Never echo the Jira token back to the user.
