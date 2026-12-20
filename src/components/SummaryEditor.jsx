import { useLayoutEffect, useRef } from 'react';
import { Annotation, StateEffect, StateField, Transaction } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, keymap, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { getSummaryImageSource, insertSummaryImages, readSummaryImage, unusedPastedImages } from '../utils/summaryImages';

const emptyImages = {};
const addImages = StateEffect.define();
const setImages = StateEffect.define();
const fromProps = Annotation.define();

class SummaryImage extends WidgetType {
  constructor(src, alt) {
    super();
    this.src = src;
    this.alt = alt;
  }

  eq(other) {
    return this.src === other.src && this.alt === other.alt;
  }

  toDOM(view) {
    const image = document.createElement('img');
    image.className = 'summary-editor-image';
    image.alt = this.alt;
    image.draggable = false;
    image.addEventListener('load', () => view.requestMeasure(), { once: true });
    image.src = this.src;
    return image;
  }
}

function imageDecorations(doc, images) {
  if (!Object.keys(images).length) return Decoration.none;

  const ranges = [];
  for (const match of doc.toString().matchAll(/!\[([^\]\n]*)\]\((sutta-image:[a-z\d-]+)\)/gi)) {
    const [markdown, alt, url] = match;
    const src = getSummaryImageSource(images, url);
    if (!src) continue;

    const from = match.index;
    const to = from + markdown.length;
    const line = doc.lineAt(from);
    ranges.push(Decoration.replace({
      widget: new SummaryImage(src, alt),
      block: from === line.from && to === line.to,
      inclusive: false,
    }).range(from, to));
  }
  return Decoration.set(ranges);
}

const attachments = StateField.define({
  create: () => ({ images: emptyImages, decorations: Decoration.none }),
  update(previous, transaction) {
    let { images } = previous;
    for (const effect of transaction.effects) {
      if (effect.is(setImages)) images = effect.value;
      if (effect.is(addImages)) images = { ...images, ...effect.value };
    }
    if (images === previous.images && !transaction.docChanged) return previous;
    return { images, decorations: imageDecorations(transaction.newDoc, images) };
  },
  provide: field => [
    EditorView.decorations.from(field, value => value.decorations),
    EditorView.atomicRanges.of(view => view.state.field(field).decorations),
  ],
});

function insertImages(view, location, images) {
  const doc = view.state.doc.toString();
  const insert = insertSummaryImages(doc, location, images);
  const leadingBreaks = doc.slice(location.to).match(/^\n{0,2}/)[0].length;
  const selection = view.state.selection.main;
  const atPaste = selection.from === location.from && selection.to === location.to;
  view.dispatch({
    changes: { ...location, insert },
    ...(atPaste ? { selection: { anchor: location.from + insert.length + leadingBreaks }, scrollIntoView: true } : {}),
    effects: addImages.of(images),
    userEvent: 'input.paste',
  });
}

export default function SummaryEditor({ value, images = emptyImages, onChange, onBlur, onDetachedPaste, onPasteError }) {
  const hostRef = useRef(null);
  const viewRef = useRef(null);
  const propsRef = useRef(null);

  useLayoutEffect(() => {
    propsRef.current = { value, images, onChange, onBlur, onDetachedPaste, onPasteError };
  }, [value, images, onChange, onBlur, onDetachedPaste, onPasteError]);

  useLayoutEffect(() => {
    const initial = propsRef.current;
    const pendingPastes = new Set();

    async function pasteImages(view, files) {
      const { from, to } = view.state.selection.main;
      const location = { from, to };
      pendingPastes.add(location);

      try {
        const entries = await Promise.all(files.map(async file => [
          `sutta-image:${crypto.randomUUID()}`, await readSummaryImage(file),
        ]));
        pendingPastes.delete(location);
        const images = Object.fromEntries(entries);
        if (viewRef.current !== view) {
          propsRef.current.onDetachedPaste(view.state.doc.toString(), location, images);
          return;
        }
        insertImages(view, location, images);
      } catch {
        propsRef.current.onPasteError();
      } finally {
        pendingPastes.delete(location);
      }
    }

    const view = new EditorView({
      parent: hostRef.current,
      doc: initial.value,
      extensions: [
        attachments.init(state => ({ images: initial.images, decorations: imageDecorations(state.doc, initial.images) })),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': 'Sửa bản giải thích', spellcheck: 'false' }),
        placeholder('Dán văn bản hoặc ảnh vào đây. Hỗ trợ Markdown và sơ đồ Mermaid.'),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.domEventHandlers({
          paste(event, editor) {
            const files = Array.from(event.clipboardData?.files || []).filter(file => file.type.startsWith('image/'));
            if (!files.length) return false;
            void pasteImages(editor, files);
            return true;
          },
          blur(_event, editor) {
            propsRef.current.onBlur(editor.state.doc.toString());
          },
        }),
        EditorView.updateListener.of(update => {
          if (!update.docChanged) return;

          for (const location of pendingPastes) {
            const wasSelection = location.from !== location.to;
            location.from = update.changes.mapPos(location.from, 1);
            location.to = wasSelection ? Math.max(location.from, update.changes.mapPos(location.to, -1)) : location.from;
          }

          if (update.transactions.some(transaction => transaction.annotation(fromProps))) return;
          const added = update.transactions.flatMap(transaction => transaction.effects).find(effect => effect.is(addImages));
          propsRef.current.onChange(update.state.doc.toString(), added?.value);
        }),
      ],
    });
    viewRef.current = view;
    view.focus();

    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, []);

  useLayoutEffect(() => {
    const view = viewRef.current;
    const sameDoc = view.state.doc.toString() === value;
    const sameImages = view.state.field(attachments).images === images;
    if (sameDoc && sameImages) return;
    view.dispatch({
      changes: sameDoc ? undefined : { from: 0, to: view.state.doc.length, insert: value },
      effects: sameImages ? undefined : setImages.of(images),
      annotations: [fromProps.of(true), Transaction.addToHistory.of(false)],
    });
  }, [value, images]);

  const unused = unusedPastedImages(value, images);
  return <div className="summary-editor">
    {unused.length > 0 && (
      <details className="summary-unused-images">
        <summary>Ảnh chưa chèn ({unused.length})</summary>
        {unused.map((url, index) => (
          <button key={url} type="button" className="btn btn-sm" onClick={() => {
            const view = viewRef.current;
            const pos = view.state.selection.main.to;
            insertImages(view, { from: pos, to: pos }, { [url]: images[url] });
            view.focus();
          }}>
            <img src={images[url]} loading="lazy" alt={`Ảnh ${index + 1}`} />
            Chèn lại
          </button>
        ))}
      </details>
    )}
    <div className="summary-editor-host" ref={hostRef} />
  </div>;
}
