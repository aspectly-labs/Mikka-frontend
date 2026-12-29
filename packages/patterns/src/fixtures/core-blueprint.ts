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
          when: 'Question answered directly without code changes',
          rule: {
            outcomeIn: ['answer'],
            directAnswer: true,
          },
        },
        {
          to: 'implement',
          when: 'Answer needs research or a tool',
          rule: {
            outcomeIn: ['answer'],
          },
        },
        {
          to: 'implement',
          when: 'Direct request needs no plan',
          rule: {
            outcomeNotIn: ['answer'],
            needsSpec: false,
          },
        },
        {
          to: 'spec',
          when: 'Engineering work requires a plan',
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
          when: 'Specification approved and ready to implement',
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
          when: 'Answer is ready to send',
          rule: {
            outcomeIn: ['answer'],
          },
        },
        {
          to: 'completed',
          when: 'Requested files delivered directly in the thread',
          rule: {
            outcomeIn: ['deliverable'],
            directDelivery: true,
          },
        },
        {
          to: 'handoff',
          when: 'Repair after an earlier independent review goes straight to handoff',
          rule: {
            outcomeNotIn: ['answer'],
            reviewed: true,
          },
        },
        {
          to: 'review',
          when: 'Candidate ready for independent review',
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
          when: 'Independent review requested changes',
          rule: {
            repair: true,
          },
        },
        {
          to: 'handoff',
          when: 'Independent review completed and ready for human handoff',
        },
      ],
    },
    {
      id: 'handoff',
      name: 'Handoff',
      description: 'Human review, approval, and publication or acceptance of the candidate.',
      internalStage: 'approval',
      internalStages: ['approval', 'publish', 'monitor'],
      gate: 'human_review',
      skippable: true,
      to: [
        {
          to: 'implement',
          when: 'Owner requested changes to the candidate',
          rule: {
            repair: true,
          },
        },
        {
          to: 'completed',
          when: 'Report accepted or changes published',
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
          when: 'Question answered directly without human handoff',
          rule: {
            outcomeIn: ['answer'],
          },
        },
        {
          to: 'completed',
          when: 'Requested files delivered directly in the thread',
          rule: {
            outcomeIn: ['deliverable'],
            directDelivery: true,
          },
        },
        {
          to: 'handoff',
          when: 'Work scope completed with a candidate for human review',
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
  digest: '705071c6e9b98cd01858dc1e4e5c1eed0f230d1f3db86634d696b53117e3d416',
  yaml: 'specVersion: 0.2.0\nid: core\nname: Core Factory\ndescription: Answer questions, deliver files, or prepare a reviewed change for approval.\nentry: work\nstages:\n  - id: triage\n    name: Triage\n    description: Clarify missing information or permissions, or answer straightforward questions directly.\n    internalStage: clarify\n    workerId: triager\n    scopeId: work\n    skippable: true\n    to:\n      - to: completed\n        when: Question answered directly without code changes\n        rule:\n          outcomeIn:\n            - answer\n          directAnswer: true\n      - to: implement\n        when: Answer needs research or a tool\n        rule:\n          outcomeIn:\n            - answer\n      - to: implement\n        when: Direct request needs no plan\n        rule:\n          outcomeNotIn:\n            - answer\n          needsSpec: false\n      - to: spec\n        when: Engineering work requires a plan\n  - id: spec\n    name: Plan\n    description: Author a concrete plan and acceptance criteria.\n    internalStage: spec\n    workerId: planner\n    gate: spec_approval\n    scopeId: work\n    skippable: true\n    to:\n      - to: implement\n        when: Specification approved and ready to implement\n  - id: implement\n    name: Implement\n    description: Execute the requested change or produce the answer.\n    internalStage: execute\n    workerId: implementer\n    scopeId: work\n    to:\n      - to: completed\n        when: Answer is ready to send\n        rule:\n          outcomeIn:\n            - answer\n      - to: completed\n        when: Requested files delivered directly in the thread\n        rule:\n          outcomeIn:\n            - deliverable\n          directDelivery: true\n      - to: handoff\n        when: Repair after an earlier independent review goes straight to handoff\n        rule:\n          outcomeNotIn:\n            - answer\n          reviewed: true\n      - to: review\n        when: Candidate ready for independent review\n        rule:\n          outcomeNotIn:\n            - answer\n          reviewed: false\n  - id: review\n    name: Review\n    description: Independently verify acceptance criteria on the immutable candidate.\n    internalStage: review\n    workerId: reviewer\n    scopeId: work\n    skippable: true\n    to:\n      - to: implement\n        when: Independent review requested changes\n        rule:\n          repair: true\n      - to: handoff\n        when: Independent review completed and ready for human handoff\n  - id: handoff\n    name: Handoff\n    description: Human review, approval, and publication or acceptance of the candidate.\n    internalStage: approval\n    internalStages:\n      - approval\n      - publish\n      - monitor\n    gate: human_review\n    skippable: true\n    to:\n      - to: implement\n        when: Owner requested changes to the candidate\n        rule:\n          repair: true\n      - to: completed\n        when: Report accepted or changes published\nscopes:\n  - id: work\n    name: Work\n    description: Iterative triage, planning, implementation, and independent review loop.\n    entry: triage\n    stageIds:\n      - triage\n      - spec\n      - implement\n      - review\n    to:\n      - to: completed\n        when: Question answered directly without human handoff\n        rule:\n          outcomeIn:\n            - answer\n      - to: completed\n        when: Requested files delivered directly in the thread\n        rule:\n          outcomeIn:\n            - deliverable\n          directDelivery: true\n      - to: handoff\n        when: Work scope completed with a candidate for human review\ngates:\n  - id: spec_approval\n    kind: spec_approval\n    name: Spec approval\n    description: Human approval required before implementation starts.\n    stageId: spec\n  - id: human_review\n    kind: human_review\n    name: Human review\n    description: Human review and approval required before publication or merge.\n    stageId: handoff\n',
}
