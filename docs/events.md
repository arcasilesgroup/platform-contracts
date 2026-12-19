# Event types

The event contract has **29** event types. Each row's type name matches the file
`schemas/events/<type>.schema.json`. A test compares this table with the
schema directory and with the fixture directory, so a new event type cannot
ship undeclared: add the schema, the fixture, and this row together.

Every event uses the CloudEvents 1.0.2 envelope in
`schemas/envelope.schema.json`. Subject and target scoping is defined once in
[the envelope contract](../README.md#envelope).

| Type | Emitted by | When |
|---|---|---|
| `task.created` | `orchestrator.tasks` | A task was added to the orchestrator backlog. |
| `task.started` | `orchestrator.tasks` | Work started on a task. |
| `task.held` | `orchestrator.tasks` | A task is held waiting for a person or an external decision. |
| `task.released` | `orchestrator.tasks` | A held task was released back to the backlog. |
| `task.done` | `orchestrator.tasks` | A task reached its done state. Optional `data.commit` names the full commit id that holds the finished work: 40 or 64 lower-case hexadecimal characters. |
| `task.forwarded` | `orchestrator.homes` | A task moved to the home that writes its project, after the captain confirmed the request (design 4.5). |
| `lane.opened` | `orchestrator.watch` | A lane opened with an agent terminal and a worktree lease. |
| `lane.state_changed` | `orchestrator.watch` | A lane's terminal changed state, reconciled from the herdr-core stream; time is stamped by the watcher and argv is dropped. |
| `lane.needs_input` | `orchestrator.watch` | A lane is asking for a person's input. |
| `lane.closed` | `orchestrator.watch` | A lane closed and its worktree lease was returned. |
| `agent.turn_finished` | `hook.stop` | An agent ended a turn, reported by the Stop hook. |
| `guardrail.denied` | `guard.pretooluse` | An agent PreToolUse guard refused a tool call. |
| `check.finished` | `ai-engineering` | One check finished. |
| `pipeline.stage_finished` | `ai-engineering` | One gate of a pipeline run finished (stages 1-4 and 7 by AI Engineering, 5-6 by the orchestrator). |
| `pipeline.finished` | `orchestrator.pipeline` | A pipeline run finished. |
| `pr.opened` | `orchestrator.forge` | A pull request was opened through gh-axi or ado-axi. |
| `pr.checks_changed` | `orchestrator.watch` | The forge reported a change in a pull request's checks. |
| `pr.merged` | `orchestrator.forge` | A pull request was merged. |
| `decision.requested` | `orchestrator.decisions` | Something needs a person's decision. Optional `data.tradeoffs` holds one sentence per option in the order of `options`, saying what each option gives and what it costs; optional `data.recommended` names the one option recommended, equal to an entry of `options`. |
| `decision.answered` | `orchestrator.decisions` | A person answered a decision. |
| `artifact.published` | `artifacts.server` | Arcasiles Artifacts published a new version of an artifact. |
| `artifact.feedback` | `artifacts.server` | A person sent a note or a side-panel message on an artifact. data.kind is `note` or `message`. |
| `artifact.replied` | `artifacts.agent` | An agent replied in an artifact panel. |
| `artifact.version_picked` | `artifacts.server` | A person picked a version of an artifact. |
| `artifact.closed` | `artifacts.server` | An artifact review ended. |
| `model.selected` | `model-router` | model-router selected a model for a role. |
| `quota.low` | `quota.reader` | A provider is running low on quota. |
| `secret.expiring` | `secrets` | A secret nears its expiry or rotation date. Secret name only: no field in this event carries a secret value (design 5.8). |
| `secret.rotated` | `secrets` | A secret was rotated. Secret name only: no field in this event carries a secret value (design 5.8). |
