import { BaseEdge, getSmoothStepPath, type EdgeProps, type SmoothStepPathOptions } from '@xyflow/react'
import { SELF_LOOP_OFFSET, selfLoopLabelPosition, type BlueprintEdge } from './BlueprintLayout'

type SelfLoopEdgeProps = EdgeProps<BlueprintEdge> & { pathOptions?: SmoothStepPathOptions }

export function BlueprintSelfLoopEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  label,
  labelStyle,
  labelShowBg,
  labelBgStyle,
  labelBgPadding,
  labelBgBorderRadius,
  markerEnd,
  markerStart,
  pathOptions,
  interactionWidth,
  data,
}: SelfLoopEdgeProps) {
  const offset = pathOptions?.offset ?? SELF_LOOP_OFFSET
  const [path] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: pathOptions?.borderRadius,
    offset,
  })
  const { labelX, labelY } = selfLoopLabelPosition(sourceX, sourceY, targetY, offset)
  return (
    <g
      className="blueprint-loop-edge"
      data-connected={data?.connected || undefined}
      data-dimmed={data?.dimmed || undefined}
    >
      <BaseEdge
        id={id}
        path={path}
        labelX={labelX}
        labelY={labelY}
        label={label}
        labelStyle={labelStyle}
        labelShowBg={labelShowBg}
        labelBgStyle={labelBgStyle}
        labelBgPadding={labelBgPadding}
        labelBgBorderRadius={labelBgBorderRadius}
        markerEnd={markerEnd}
        markerStart={markerStart}
        interactionWidth={interactionWidth}
      />
    </g>
  )
}
