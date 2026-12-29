import type { FactoryBlueprint } from '@mikka/client'

// Snapshot of the public Factory blueprint, including its YAML and digest.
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
      scopeId: 'work',
      skippable: true,
      to: [
        {
          to: 'completed',
          when: 'If the question can be answered immediately',
          rule: {
            outcomeIn: ['answer'],
            directAnswer: true,
          },
        },
        {
          to: 'implement',
          when: 'If the answer needs research or a tool',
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
          when: 'If this task has already had its independent review',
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
      description: 'Human review, approval, and publication or acceptance of the candidate.',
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
          when: 'When the owner accepts the delivery or merges the changes',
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
          when: 'If the answer needs no approval',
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
          when: 'If the candidate needs a decision from the owner',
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
  digest: 'f463255261590ebbadeaa79af061058c1f3133a4d92a0ba23a04e01857f913b2',
  yaml: 'specVersion: 0.2.0\nid: core\nname: Core Factory\ndescription: Answer questions, deliver files, or prepare a reviewed change for approval.\nentry: work\nstages:\n  - id: triage\n    name: Triage\n    description: Clarify missing information or permissions, or answer straightforward questions directly.\n    internalStage: clarify\n    workerId: triager\n    scopeId: work\n    skippable: true\n    to:\n      - to: completed\n        when: If the question can be answered immediately\n        rule:\n          outcomeIn:\n            - answer\n          directAnswer: true\n      - to: implement\n        when: If the answer needs research or a tool\n        rule:\n          outcomeIn:\n            - answer\n      - to: implement\n        when: If the work can start without a plan\n        rule:\n          outcomeNotIn:\n            - answer\n          needsSpec: false\n      - to: spec\n        when: If the work requires a plan\n  - id: spec\n    name: Plan\n    description: Author a concrete plan and acceptance criteria.\n    internalStage: spec\n    workerId: planner\n    gate: spec_approval\n    scopeId: work\n    skippable: true\n    to:\n      - to: implement\n        when: Once the owner approves the plan\n  - id: implement\n    name: Implement\n    description: Execute the requested change or produce the answer.\n    internalStage: execute\n    workerId: implementer\n    scopeId: work\n    to:\n      - to: completed\n        when: When the answer is ready to send\n        rule:\n          outcomeIn:\n            - answer\n      - to: completed\n        when: If the files can be delivered directly in the thread\n        rule:\n          outcomeIn:\n            - deliverable\n          directDelivery: true\n      - to: handoff\n        when: If this task has already had its independent review\n        rule:\n          outcomeNotIn:\n            - answer\n          reviewed: true\n      - to: review\n        when: If the candidate needs its first independent review\n        rule:\n          outcomeNotIn:\n            - answer\n          reviewed: false\n  - id: review\n    name: Review\n    description: Independently verify acceptance criteria on the immutable candidate.\n    internalStage: review\n    workerId: reviewer\n    scopeId: work\n    skippable: true\n    to:\n      - to: implement\n        when: If the reviewer requests changes\n        rule:\n          repair: true\n      - to: handoff\n        when: When the review is ready for the owner\n  - id: handoff\n    name: Handoff\n    description: Human review, approval, and publication or acceptance of the candidate.\n    internalStage: approval\n    internalStages:\n      - approval\n      - publish\n    gate: human_review\n    skippable: true\n    to:\n      - to: implement\n        when: If the owner requests changes\n        rule:\n          repair: true\n      - to: completed\n        when: When the owner accepts the delivery or merges the changes\nscopes:\n  - id: work\n    name: Work\n    description: Iterative triage, planning, implementation, and independent review loop.\n    entry: triage\n    stageIds:\n      - triage\n      - spec\n      - implement\n      - review\n    to:\n      - to: completed\n        when: If the answer needs no approval\n        rule:\n          outcomeIn:\n            - answer\n      - to: completed\n        when: If the files can be delivered directly in the thread\n        rule:\n          outcomeIn:\n            - deliverable\n          directDelivery: true\n      - to: handoff\n        when: If the candidate needs a decision from the owner\ngates:\n  - id: spec_approval\n    kind: spec_approval\n    name: Spec approval\n    description: Human approval required before implementation starts.\n    stageId: spec\n  - id: human_review\n    kind: human_review\n    name: Human review\n    description: Human review and approval required before publication or merge.\n    stageId: handoff\n',
}
