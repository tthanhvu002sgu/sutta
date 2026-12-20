import { memo, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import { remarkBreakTags } from '../utils/remarkBreakTags';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { useMermaidReader } from '../utils/mermaidReader';
import { useMathReader } from '../utils/mathReader';
import { mathChain } from '../utils/mathChain';
import { getSummaryImageSource, isSummaryImageSource } from '../utils/summaryImages';
import { useApp } from '../context/AppContext';

// remark-math treats $$...$$ on a single line as inline math.
function remarkChains() {
  return (tree, file) => {
    function visit(node) {
      if ((node.type === 'math' || node.type === 'inlineMath') && mathChain(node.value)
        && (node.type === 'math' || String(file).startsWith('$$', node.position.start.offset))) {
        node.data = {
          hName: 'span',
          hProperties: { className: ['sutta-math', 'display'] },
          hChildren: [{ type: 'text', value: '$$' + node.value + '$$' }],
        };
      }
      node.children?.forEach(visit);
    }
    visit(tree);
  };
}

const summaryBlocks = {
  pre({ node, children }) {
    const languages = node.children[0]?.properties?.className;
    const isMermaid = languages?.some(language => language.toLowerCase() === 'language-mermaid');
    const pre = <pre>{children}</pre>;
    return isMermaid ? <div className="sutta-mermaid">{pre}</div> : pre;
  },
};

function BlobPreview({ source, alt, title, fallback }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let disposed = false;
    let objectUrl;
    fetch(source).then(response => response.blob()).then(blob => {
      if (disposed) return;
      objectUrl = URL.createObjectURL(blob);
      setSrc(objectUrl);
    }).catch(() => { if (!disposed) setSrc(''); });
    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [source]);
  if (src === null) return alt || null;
  return src ? <img src={src} alt={alt} title={title} onError={() => setSrc('')} /> : fallback;
}

function SummaryPreviewImage({ url, alt, title, images, onAttach }) {
  const { account, syncLibrary, cloudStatus } = useApp();
  const fileInput = useRef(null);
  const [failedSource, setFailedSource] = useState(null);
  const localOnly = /^(?:sutta-image:|file:|blob:|[a-z]:(?:[\\/]|%5c)|%5c%5c)/i.test(url);
  const relative = Boolean(url) && !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url);
  const remote = /^(?:https?:)?\/\//i.test(url);
  const canAttach = onAttach && (localOnly || relative || remote);
  const source = getSummaryImageSource(images, url) || (isSummaryImageSource(url) ? url : '')
    || (localOnly ? '' : defaultUrlTransform(url));

  if (source && failedSource !== source) {
    return <img src={source} alt={alt} title={title} onError={() => setFailedSource(source)} />;
  }
  const missing = !source && url.startsWith('sutta-image:');
  const fallback = (
    <span className="summary-image-error">
      <span>{missing ? 'Thiếu tệp ảnh' : 'Không tải được ảnh'}{alt && ` “${alt}”`}.</span>
      {source && (
        <button type="button" className="btn btn-sm" onClick={event => {
          event.preventDefault();
          setFailedSource(null);
        }}>
          Thử lại
        </button>
      )}
      {missing && account && (
        <button type="button" className="btn btn-sm" disabled={['checking', 'saving'].includes(cloudStatus)}
          onClick={event => { event.preventDefault(); void syncLibrary(); }}>
          Đồng bộ lại
        </button>
      )}
      {canAttach && <>
        <button type="button" className="btn btn-sm" onClick={event => {
          event.preventDefault();
          fileInput.current.click();
        }}>
          Chọn tệp ảnh
        </button>
        <input ref={fileInput} type="file" accept="image/*" hidden onChange={event => {
          const file = event.currentTarget.files[0];
          event.currentTarget.value = '';
          if (file) onAttach(url, file);
        }} />
      </>}
    </span>
  );
  // Retry embedded images through a short URL if the browser rejected the data URL.
  return isSummaryImageSource(source)
    ? <BlobPreview source={source} alt={alt} title={title} fallback={fallback} />
    : fallback;
}

function summaryUrlTransform(url, attribute, node) {
  // The image component validates its source and can recover local references.
  if (node.tagName === 'img' && attribute === 'src') return url;
  return defaultUrlTransform(url);
}

export default memo(function MarkdownSummary({ content, images, onAttach, onLayout }) {
  const ref = useRef(null);
  useMermaidReader(ref);
  useMathReader(ref, true);
  useEffect(() => onLayout(), [onLayout, content, images]);

  const components = useMemo(() => ({
    ...summaryBlocks,
    img: ({ src = '', alt, title }) => <SummaryPreviewImage url={src} alt={alt} title={title} images={images} onAttach={onAttach} />,
  }), [images, onAttach]);

  return <div ref={ref}><ReactMarkdown components={components} urlTransform={summaryUrlTransform} remarkPlugins={[remarkMath, remarkGfm, remarkBreakTags, remarkChains]} rehypePlugins={[rehypeKatex]}>{content}</ReactMarkdown></div>;
});
