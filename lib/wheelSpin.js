export function selectWeightedWheelSegment(segments, randomValue = Math.random()) {
  if (!Array.isArray(segments) || segments.length === 0) return null;

  const eligible = [];
  for (let originalIndex = 0; originalIndex < segments.length; originalIndex++) {
    if (segments[originalIndex]?.visible !== false) {
      eligible.push({ seg: segments[originalIndex], originalIndex });
    }
  }
  if (eligible.length === 0) return null;

  const safeRandomValue =
    Number.isFinite(randomValue) && randomValue >= 0 && randomValue < 1
      ? randomValue
      : 0;
  const totalWeight = eligible.reduce((sum, item) => {
    const weight = Number(item.seg?.weight);
    return sum + (Number.isFinite(weight) && weight > 0 ? weight : 1);
  }, 0);
  const selectedWeight = safeRandomValue * totalWeight;
  let cumulativeWeight = 0;

  for (let eligibleIndex = 0; eligibleIndex < eligible.length; eligibleIndex++) {
    const item = eligible[eligibleIndex];
    const weight = Number(item.seg?.weight);
    cumulativeWeight += Number.isFinite(weight) && weight > 0 ? weight : 1;
    if (selectedWeight < cumulativeWeight) {
      return {
        winnerSeg: item.seg,
        originalIndex: item.originalIndex,
        eligibleIndex,
        eligible,
      };
    }
  }

  const lastIndex = eligible.length - 1;
  return {
    winnerSeg: eligible[lastIndex].seg,
    originalIndex: eligible[lastIndex].originalIndex,
    eligibleIndex: lastIndex,
    eligible,
  };
}
