// Recognize only chains of text labels. Leave general TeX (including
// arrows inside grouped expressions) to KaTeX.
export function mathChain(tex) {
  const parts = tex.trim().split(/\\Longrightarrow\b/);
  if (parts.length < 2) return null;
  const result = [];
  for (const [index, part] of parts.entries()) {
    let value = part.trim();
    if (!value && !index) continue;
    const bold = value.match(/^\\mathbf\{(.*)\}$/s);
    if (bold) value = bold[1].trim();
    const label = value.match(/^\\text\{([^{}\\]*)\}(?:\s*\(\s*\\textit\{([^{}\\]+)\}\s*\))?$/);
    if (!label && value !== '\\dots') return null;
    result.push({ arrow: index > 0, bold: !!bold, text: label ? label[1].trim() : '…', term: label?.[2] });
  }
  return result;
}

export function drawChain(parts, preview) {
  for (const { arrow, bold, text, term } of parts) {
    const step = document.createElement('span');
    step.style.display = 'inline-block';
    step.style.maxWidth = '100%';
    if (arrow) step.append('⟹ ');
    const label = document.createElement(bold ? 'strong' : 'span');
    label.textContent = text;
    if (term) {
      const em = document.createElement('em');
      em.textContent = term;
      label.append(' (', em, ')');
    }
    step.append(label);
    preview.append(step, ' ');
  }
}
