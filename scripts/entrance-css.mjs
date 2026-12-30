import postcss from "postcss";

// Filter on mandatory classes only. Conditions inside :is(), :not() and :has()
// stay intact, so language, keyboard focus and responsive rules still apply.
export function entranceCss(css, markup) {
  const classes = new Set([...markup.matchAll(/class="([^"]+)"/g)].flatMap(match => match[1].split(" ")));
  const sheet = postcss.parse(css);
  sheet.walkRules(rule => {
    const selectors = rule.selectors.filter(selector => {
      let positive = selector.replace(/\[[^\]]*\]/g, "");
      while (/\([^()]*\)/.test(positive)) positive = positive.replace(/\([^()]*\)/g, "");
      return [...positive.matchAll(/\.([\w-]+)/g)].every(match => classes.has(match[1]));
    });
    if (selectors.length) rule.selectors = selectors;
    else rule.remove();
  });
  sheet.walkAtRules(rule => { if (rule.nodes?.length === 0) rule.remove(); });
  return sheet.toString();
}
