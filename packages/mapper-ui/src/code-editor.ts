/**
 * Zero-dependency raw DataSonnet code editor with synchronized line numbers and Tab indentation.
 * Used when the mapper is ejected to raw Code mode and no host <slot name="code-editor"> is provided.
 */
export function createBuiltInCodeEditor(
  initialValue: string,
  readOnly: boolean,
  onChange: (value: string) => void,
): { container: HTMLElement; setValue: (v: string) => void } {
  const container = document.createElement('div');
  container.className = 'code-editor-wrap';

  const gutter = document.createElement('div');
  gutter.className = 'code-editor__gutter';
  gutter.setAttribute('aria-hidden', 'true');

  const textarea = document.createElement('textarea');
  textarea.className = 'code-editor__input';
  textarea.spellcheck = false;
  textarea.readOnly = readOnly;
  textarea.value = initialValue;
  textarea.setAttribute('aria-label', 'DataSonnet raw script editor');

  const updateGutter = (): void => {
    const lineCount = Math.max(1, textarea.value.split('\n').length);
    const nums: string[] = [];
    for (let i = 1; i <= lineCount; i++) {
      nums.push(String(i));
    }
    gutter.textContent = nums.join('\n');
  };

  textarea.addEventListener('input', () => {
    updateGutter();
    onChange(textarea.value);
  });

  textarea.addEventListener('scroll', () => {
    gutter.scrollTop = textarea.scrollTop;
  });

  textarea.addEventListener('keydown', ev => {
    if (ev.key === 'Tab' && !readOnly) {
      ev.preventDefault();
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      textarea.value = `${textarea.value.slice(0, start)}  ${textarea.value.slice(end)}`;
      textarea.selectionStart = textarea.selectionEnd = start + 2;
      updateGutter();
      onChange(textarea.value);
    }
  });

  updateGutter();
  container.appendChild(gutter);
  container.appendChild(textarea);

  return {
    container,
    setValue: (v: string) => {
      if (textarea.value !== v) {
        textarea.value = v;
        updateGutter();
      }
    },
  };
}
