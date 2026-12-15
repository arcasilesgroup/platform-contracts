// Compile-only proof that the generated TypeScript types describe the fixtures.
import type {
  CheckResult,
  CloudEvent,
  EventType,
  LaneStateChangedEvent,
  LaneStateChangedData,
  PlatformEvent,
  TaskCreatedEvent,
} from "../generated/typescript/index";

const laneData: LaneStateChangedData = {
  target: { project: "ai-engineering", task: "task-42", lane: "lane-7" },
  from: "working",
  to: "blocked",
  reason: "needs_input",
  evidence: ["runs/01JF3Q7M2V4T1K9R7C5B0N8DX/checks.json"],
};

const laneEvent: LaneStateChangedEvent = {
  specversion: "1.0",
  schema: "arcasiles.event/v1",
  id: "01JF3Q8Z6M2V4T1K9R7C5B0N8D",
  time: "2026-12-12T15:40:02Z",
  source: "orchestrator.watch",
  type: "lane.state_changed",
  subject: "lane-7",
  data: laneData,
};

const taskEvent: TaskCreatedEvent = {
  specversion: "1.0",
  schema: "arcasiles.event/v1",
  id: "01JF3Q8Z6M2V4T1K9R7C5B0N8E",
  time: "2026-12-12T15:40:02Z",
  source: "orchestrator.tasks",
  type: "task.created",
  subject: "task-42",
  data: {
    target: { project: "ai-engineering", task: "task-42" },
    title: "Define platform contracts v1",
  },
};

const generic: CloudEvent<"lane.state_changed", LaneStateChangedData> = laneEvent;
const events: PlatformEvent[] = [generic, taskEvent];
const eventType: EventType = events[0].type;

const checkResult: CheckResult = {
  schema: "arcasiles.check-result/v1",
  check: "pqc.hybrid-tls",
  command: "ai-eng check run pqc.hybrid-tls",
  tool: { name: "node:tls", version: "26.14.0" },
  outcome: "pass",
  exitCode: 0,
  findings: [],
  durationMs: 412,
  startedAt: "2026-12-12T15:31:07Z",
};

void eventType;
void checkResult;
