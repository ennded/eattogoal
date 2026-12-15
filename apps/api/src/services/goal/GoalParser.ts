import type { CustomGoalResult, MainGoalCard, AddOnCard } from '@eat2goal/shared';

export interface GoalParser {
  parse(text: string, currentWeightKg?: number): CustomGoalResult;
}

// Keyword-based safety rules:
// - Medical keywords → see_doctor
// - Weekly loss > 1 kg (inferred from text) → adjusted
// - Target weight < 45 kg → see_doctor (rough proxy for dangerously low BMI)
export class MockGoalParser implements GoalParser {
  parse(text: string, currentWeightKg?: number): CustomGoalResult {
    const lower = text.toLowerCase();

    let mainGoal: MainGoalCard = 'eat_healthy';
    if (/\b(lose|weight.?loss|slim|cut|reduce weight)\b/.test(lower)) mainGoal = 'lose';
    else if (/\b(gain|bulk|weight.?gain|increase weight)\b/.test(lower)) mainGoal = 'gain';
    else if (/\b(muscle|strength|build|gym|workout)\b/.test(lower)) mainGoal = 'build_muscle';

    const addOns: AddOnCard[] = [];
    if (/\b(protein|high protein|more protein)\b/.test(lower)) addOns.push('more_protein');
    if (/\b(budget|cheap|affordable|save money)\b/.test(lower)) addOns.push('budget');
    if (/\b(quick|fast|easy|30\s*min)\b/.test(lower)) addOns.push('quick_meals');
    if (/\b(home|homemade|home.?cooked|ghar)\b/.test(lower)) addOns.push('home_style');

    const weightMatch = lower.match(/(\d+(?:\.\d+)?)\s*kg/);
    const targetWeightKg = weightMatch?.[1] !== undefined ? parseFloat(weightMatch[1]) : undefined;

    const unsafeKeywords =
      /\b(doctor|medical|pregnancy|pregnant|diabetes|kidney|liver|insulin|pcos|cholesterol)\b/;
    if (unsafeKeywords.test(lower)) {
      return { mainGoal, addOns, targetWeightKg, safety: 'see_doctor' };
    }

    if (mainGoal === 'lose' && targetWeightKg !== undefined) {
      if (targetWeightKg < 45) {
        return { mainGoal, addOns, targetWeightKg, safety: 'see_doctor' };
      }
      if (currentWeightKg !== undefined && currentWeightKg > targetWeightKg) {
        const timeMatch = lower.match(/in\s+(\d+)\s*(week|month)/);
        if (timeMatch?.[1] && timeMatch?.[2]) {
          const amount = parseInt(timeMatch[1], 10);
          const unit: string = timeMatch[2];
          const weeks = unit === 'month' ? amount * 4 : amount;
          const weeklyLoss = (currentWeightKg - targetWeightKg) / weeks;
          if (weeklyLoss > 1) {
            return { mainGoal, addOns, targetWeightKg, safety: 'adjusted' };
          }
        }
      }
    }

    return { mainGoal, addOns, targetWeightKg, safety: 'ok' };
  }
}
