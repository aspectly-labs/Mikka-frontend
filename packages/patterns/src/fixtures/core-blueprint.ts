import type { FactoryBlueprint } from '@mikka/client'

// Full public GET /blueprint document. Keep the ordered routes, YAML and digest together.
export const coreBlueprint: FactoryBlueprint = {
  specVersion: '0.2.0',
  id: 'core',
  name: 'Core Factory',
  description: 'Answer questions, deliver files, or prepare a reviewed change for approval.',
  entry: 'work',
  stages: [
    {
      id: 'triage',
      name: 'Triage',
      description:
        'Clarify missing information or permissions, or answer straightforward questions directly.',
      internalStage: 'clarify',
      workerId: 'triager',
      intake: {
        harness: 'eve',
        onMissingInput: 'wait',
        answer:
          'Answer directly when the person asks for an explanation, advice or a result you can provide from this conversation.',
        question: 'Ask one useful question when you lack a necessary decision, detail or permission.',
        research:
          'Use read-only research when the user asks you to investigate, look up, verify or explain something that requires inspecting files, live data or tools. Return findings and sources without changing anything. Research alone never authorizes an edit.',
        execution:
          'Request implementation only when the person actually wants a change or a new artifact. Describe the requested work faithfully.',
      },
      scopeId: 'work',
      to: [
        {
          to: 'handoff',
          when: 'If the reply is ready to deliver',
          rule: {
            outcomeIn: ['answer'],
            directAnswer: true,
          },
        },
        {
          to: 'implement',
          when: 'If the answer needs a read-only investigation',
          rule: {
            outcomeIn: ['answer'],
          },
        },
        {
          to: 'implement',
          when: 'If the work can start without a plan',
          rule: {
            outcomeNotIn: ['answer'],
            needsSpec: false,
          },
        },
        {
          to: 'spec',
          when: 'If the work requires a plan',
        },
      ],
    },
    {
      id: 'spec',
      name: 'Plan',
      description: 'Author a concrete plan and acceptance criteria.',
      internalStage: 'spec',
      workerId: 'planner',
      gate: 'spec_approval',
      scopeId: 'work',
      skippable: true,
      to: [
        {
          to: 'implement',
          when: 'Once the owner approves the plan',
          rule: {
            repair: false,
          },
        },
        {
          to: 'spec',
          when: 'If the owner requests changes to the plan',
          rule: {
            repair: true,
          },
        },
      ],
    },
    {
      id: 'implement',
      name: 'Implement',
      description: 'Execute the requested change or produce the answer.',
      internalStage: 'execute',
      workerId: 'implementer',
      scopeId: 'work',
      to: [
        {
          to: 'completed',
          when: 'When the answer is ready to send',
          rule: {
            outcomeIn: ['answer'],
          },
        },
        {
          to: 'completed',
          when: 'If the files can be delivered directly in the thread',
          rule: {
            outcomeIn: ['deliverable'],
            directDelivery: true,
          },
        },
        {
          to: 'handoff',
          when: 'If this request has already had its independent review',
          rule: {
            outcomeNotIn: ['answer'],
            reviewed: true,
          },
        },
        {
          to: 'review',
          when: 'If the candidate needs its first independent review',
          rule: {
            outcomeNotIn: ['answer'],
            reviewed: false,
          },
        },
      ],
    },
    {
      id: 'review',
      name: 'Review',
      description: 'Independently verify acceptance criteria on the immutable candidate.',
      internalStage: 'review',
      workerId: 'reviewer',
      scopeId: 'work',
      skippable: true,
      to: [
        {
          to: 'implement',
          when: 'If the reviewer requests changes',
          rule: {
            repair: true,
          },
        },
        {
          to: 'handoff',
          when: 'When the review is ready for the owner',
        },
      ],
    },
    {
      id: 'handoff',
      name: 'Handoff',
      description: 'Deliver an answer immediately or collect a decision on a candidate.',
      internalStage: 'approval',
      internalStages: ['approval', 'publish'],
      gate: 'human_review',
      skippable: true,
      to: [
        {
          to: 'implement',
          when: 'If the owner requests changes',
          rule: {
            repair: true,
          },
        },
        {
          to: 'completed',
          when: 'When the answer is delivered, the owner accepts the delivery, or the changes merge',
        },
      ],
    },
  ],
  scopes: [
    {
      id: 'work',
      name: 'Work',
      description: 'Iterative triage, planning, implementation, and independent review loop.',
      entry: 'triage',
      stageIds: ['triage', 'spec', 'implement', 'review'],
      to: [
        {
          to: 'completed',
          when: 'If a worker has returned a researched answer',
          rule: {
            outcomeIn: ['answer'],
            directAnswer: false,
          },
        },
        {
          to: 'completed',
          when: 'If the files can be delivered directly in the thread',
          rule: {
            outcomeIn: ['deliverable'],
            directDelivery: true,
          },
        },
        {
          to: 'handoff',
          when: 'If the reply or candidate is ready for handoff',
        },
      ],
    },
  ],
  gates: [
    {
      id: 'spec_approval',
      kind: 'spec_approval',
      name: 'Spec approval',
      description: 'Human approval required before implementation starts.',
      stageId: 'spec',
    },
    {
      id: 'human_review',
      kind: 'human_review',
      name: 'Human review',
      description: 'Human review and approval required before publication or merge.',
      stageId: 'handoff',
    },
  ],
  digest: 'bc14451f91332b6b9422896d6fd0c733a381ea45d93dd182b36d1f91c6992cc8',
  yaml: 'specVersion: 0.2.0\nid: core\nname: Core Factory\ndescription: Answer questions, deliver files, or prepare a reviewed change for approval.\nentry: work\nstages:\n  - id: triage\n    name: Triage\n    description: Clarify missing information or permissions, or answer straightforward questions directly.\n    internalStage: clarify\n    workerId: triager\n    intake:\n      harness: eve\n      onMissingInput: wait\n      answer: >-\n        Answer directly when the person asks for an explanation, advice or a result you can provide\n        from this conversation.\n      question: Ask one useful question when you lack a necessary decision, detail or permission.\n      research: >-\n        Use read-only research when the user asks you to investigate, look up, verify or explain\n        something that requires inspecting files, live data or tools. Return findings and sources\n        without changing anything. Research alone never authorizes an edit.\n      execution: >-\n        Request implementation only when the person actually wants a change or a new artifact.\n        Describe the requested work faithfully.\n    scopeId: work\n    to:\n      - to: handoff\n        when: If the reply is ready to deliver\n        rule:\n          outcomeIn:\n            - answer\n          directAnswer: true\n      - to: implement\n        when: If the answer needs a read-only investigation\n        rule:\n          outcomeIn:\n            - answer\n      - to: implement\n        when: If the work can start without a plan\n        rule:\n          outcomeNotIn:\n            - answer\n          needsSpec: false\n      - to: spec\n        when: If the work requires a plan\n  - id: spec\n    name: Plan\n    description: Author a concrete plan and acceptance criteria.\n    internalStage: spec\n    workerId: planner\n    gate: spec_approval\n    scopeId: work\n    skippable: true\n    to:\n      - to: implement\n        when: Once the owner approves the plan\n        rule:\n          repair: false\n      - to: spec\n        when: If the owner requests changes to the plan\n        rule:\n          repair: true\n  - id: implement\n    name: Implement\n    description: Execute the requested change or produce the answer.\n    internalStage: execute\n    workerId: implementer\n    scopeId: work\n    to:\n      - to: completed\n        when: When the answer is ready to send\n        rule:\n          outcomeIn:\n            - answer\n      - to: completed\n        when: If the files can be delivered directly in the thread\n        rule:\n          outcomeIn:\n            - deliverable\n          directDelivery: true\n      - to: handoff\n        when: If this request has already had its independent review\n        rule:\n          outcomeNotIn:\n            - answer\n          reviewed: true\n      - to: review\n        when: If the candidate needs its first independent review\n        rule:\n          outcomeNotIn:\n            - answer\n          reviewed: false\n  - id: review\n    name: Review\n    description: Independently verify acceptance criteria on the immutable candidate.\n    internalStage: review\n    workerId: reviewer\n    scopeId: work\n    skippable: true\n    to:\n      - to: implement\n        when: If the reviewer requests changes\n        rule:\n          repair: true\n      - to: handoff\n        when: When the review is ready for the owner\n  - id: handoff\n    name: Handoff\n    description: Deliver an answer immediately or collect a decision on a candidate.\n    internalStage: approval\n    internalStages:\n      - approval\n      - publish\n    gate: human_review\n    skippable: true\n    to:\n      - to: implement\n        when: If the owner requests changes\n        rule:\n          repair: true\n      - to: completed\n        when: When the answer is delivered, the owner accepts the delivery, or the changes merge\nscopes:\n  - id: work\n    name: Work\n    description: Iterative triage, planning, implementation, and independent review loop.\n    entry: triage\n    stageIds:\n      - triage\n      - spec\n      - implement\n      - review\n    to:\n      - to: completed\n        when: If a worker has returned a researched answer\n        rule:\n          outcomeIn:\n            - answer\n          directAnswer: false\n      - to: completed\n        when: If the files can be delivered directly in the thread\n        rule:\n          outcomeIn:\n            - deliverable\n          directDelivery: true\n      - to: handoff\n        when: If the reply or candidate is ready for handoff\ngates:\n  - id: spec_approval\n    kind: spec_approval\n    name: Spec approval\n    description: Human approval required before implementation starts.\n    stageId: spec\n  - id: human_review\n    kind: human_review\n    name: Human review\n    description: Human review and approval required before publication or merge.\n    stageId: handoff\n',
}
