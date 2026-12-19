use platform_contracts::*;

#[test]
fn deserializes_lane_state_changed_fixture() {
    let event: LaneStateChangedEvent = serde_json::from_str(include_str!(
        "../../fixtures/events/lane.state_changed.json"
    ))
    .expect("lane.state_changed fixture must deserialize");
    assert_eq!(event.event_type, "lane.state_changed");
    assert_eq!(event.subject.as_deref(), Some("lane-7"));
    assert_eq!(event.data.from, LaneState::Working);
    assert_eq!(event.data.to, LaneState::Blocked);
    assert_eq!(event.data.target.project, "ai-engineering");
    assert_eq!(event.data.target.lane.as_deref(), Some("lane-7"));
}

#[test]
fn deserializes_all_event_fixtures_as_generic_envelope() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../fixtures/events");
    let mut count = 0;
    for entry in std::fs::read_dir(&dir).expect("fixtures/events exists") {
        let path = entry.expect("dir entry").path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }
        let text = std::fs::read_to_string(&path).expect("read fixture");
        let event: CloudEvent<serde_json::Value> =
            serde_json::from_str(&text).unwrap_or_else(|err| panic!("{}: {err}", path.display()));
        assert_eq!(event.specversion, "1.0");
        assert_eq!(event.schema, "arcasiles.event/v1");
        count += 1;
    }
    assert_eq!(count, 29, "all 29 event fixtures deserialize");
}

#[test]
fn deserializes_task_done_event_with_commit() {
    let event: TaskDoneEvent =
        serde_json::from_str(include_str!("../../fixtures/events/task.done.json"))
            .expect("task.done fixture must deserialize");
    assert_eq!(
        event.data.commit.as_deref(),
        Some("a1b2c3d4e5f60718293a4b5c6d7e8f901a2b3c4d")
    );
}

#[test]
fn deserializes_check_result_record() {
    let record: CheckResult =
        serde_json::from_str(include_str!("../../fixtures/records/check-result.json"))
            .expect("check-result fixture must deserialize");
    assert_eq!(record.schema, "arcasiles.check-result/v1");
    assert_eq!(record.check, "pqc.hybrid-tls");
    assert_eq!(record.outcome, CheckOutcome::Pass);
    assert_eq!(record.exit_code, 0);
    assert_eq!(record.duration_ms, 412);
    assert_eq!(record.tool.name, "node:tls");
    assert!(record.findings.is_empty());
}

#[test]
fn deserializes_all_record_fixtures() {
    fn load<T: serde::de::DeserializeOwned>(name: &str) -> T {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../fixtures/records")
            .join(format!("{name}.json"));
        let text = std::fs::read_to_string(&path).expect("read record fixture");
        serde_json::from_str(&text).unwrap_or_else(|err| panic!("{}: {err}", path.display()))
    }

    let task: Task = load("task");
    assert_eq!(task.status, TaskStatus::InProgress);
    let lane: Lane = load("lane");
    assert_eq!(lane.state, LaneState::Working);
    let run: PipelineRun = load("pipeline-run");
    assert_eq!(run.status, PipelineRunStatus::Passed);
    assert_eq!(run.stages.len(), 1);
    let decision: Decision = load("decision");
    assert_eq!(decision.status, DecisionStatus::Answered);
    assert_eq!(decision.tradeoffs.as_ref().map(|items| items.len()), Some(2));
    assert_eq!(decision.recommended.as_deref(), Some("yes"));
    let feedback: ArtifactFeedback = load("artifact-feedback");
    assert_eq!(feedback.kind, ArtifactFeedbackKind::Note);
    let pack: EvidencePack = load("evidence-pack");
    assert_eq!(pack.items.len(), 1);
    assert_eq!(pack.items[0].kind.as_deref(), Some("checks"));
}
