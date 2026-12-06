const clampScore = (score) => Math.max(1, Math.min(5, score));

const computeTriageScore = ({ type, description, answers = {}, duplicateCount = 0, reporterHistoryCount = 0 } = {}) => {
  const text = `${type || ""} ${description || ""}`.toLowerCase();
  let score = ({ Medical: 3, Fire: 3, Police: 3, "Crime or threat": 3, Accident: 3, Disaster: 4, Unsure: 2 })[type] || 2;
  const critical = ["unconscious", "not breathing", "cardiac", "heart attack", "stroke", "severe bleeding", "choking", "trapped", "fire spreading"];
  const high = ["bleeding", "fire", "trapped", "fracture", "broken", "chest pain", "difficulty breathing"];
  if (critical.some((word) => text.includes(word))) score = 5;
  else if (high.some((word) => text.includes(word))) score = Math.max(score, 4);
  const answerIs = (key, values) => values.includes(String(answers[key] ?? "").toLowerCase());
  if (answerIs("breathing", ["no", "false", "not breathing"]) || answerIs("fire_spreading", ["yes", "true"]) || answerIs("trapped", ["yes", "true"])) score = 5;
  else if (answerIs("conscious", ["no", "false", "unconscious"])) score = Math.max(score, 4);
  if (Number(duplicateCount) > 0) score += Math.min(2, Math.floor(Number(duplicateCount) / 2) + 1);
  if (Number(reporterHistoryCount) >= 3) score += 1;
  return clampScore(score);
};

module.exports = { computeTriageScore };
