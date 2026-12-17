/** A recorded fill + immediately following Add click is a template. */
export function expandRecordedRepeats(recipe, values) {
  const steps = recipe.steps || [];
  const specs = new Map((recipe.repeaters || []).map(item => [item.fillStepId, item]));
  const expanded = [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i], spec = specs.get(step.id);
    if (!spec) { expanded.push(structuredClone(step)); continue; }
    const click = steps[i+1];
    if (!click || click.id !== spec.addStepId || click.op !== 'click' || !['fill','type'].includes(step.op) || step.fieldId !== spec.fieldId) {
      throw new Error('A repeatable field no longer matches its original recorded fill/Add pair. Reconfigure it with the operator command.');
    }
    const features = values[spec.fieldId];
    if (!Array.isArray(features) || features.length < 1 || features.length > 10) throw new Error('Repeatable fields require 1–10 values.');
    for (let j = 0; j < features.length; j++) {
      expanded.push({...structuredClone(step),id:`${step.id}:item${j+1}`,repeatIndex:j,repeatCount:features.length});
      expanded.push({...structuredClone(click),id:`${click.id}:item${j+1}`,repeatIndex:j,repeatCount:features.length});
    }
    i++;
  }
  return expanded;
}
