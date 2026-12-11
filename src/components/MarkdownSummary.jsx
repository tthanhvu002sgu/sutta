import { memo, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { useMermaidReader } from '../utils/mermaidReader';
import { getSummaryImageSource, isSummaryImageSource } from '../utils/summaryImages';

const summaryBlocks = {
  pre({ node, children }) {
    const languages = node.children[0]?.properties?.className;
    const isMermaid = languages?.some(language => language.toLowerCase() === 'language-mermaid');
    const pre = <pre>{children}</pre>;
    return isMermaid ? <div className="sutta-mermaid">{pre}</div> : pre;
  },
};

function SummaryPreviewImage({ url, alt, title, images, onAttach }) {
  const fileInput = useRef(null);
  const [failedSource, setFailedSource] = useState(null);
  const localOnly = /^(?:sutta-image:|file:|blob:|[a-z]:(?:[\\/]|%5c)|%5c%5c)/i.test(url);
  const relative = Boolean(url) && !/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url);
  const canAttach = localOnly || relative;
  const source = getSummaryImageSource(images, url) || (isSummaryImageSource(url) ? url : '')
    || (localOnly ? '' : defaultUrlTransform(url));

  if (source && failedSource !== source) {
    return <img src={source} alt={alt} title={title} onError={() => setFailedSource(source)} />;
  }
  if (!canAttach) return alt || null;

  return (
    <span>
      {alt || 'Ảnh trong Markdown'}{' '}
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
    </span>
  );
}

function summaryUrlTransform(url, attribute, node) {
  // The image component validates its source and can recover local references.
  if (node.tagName === 'img' && attribute === 'src') return url;
  return defaultUrlTransform(url);
}

export default memo(function MarkdownSummary({ content, images, onAttach, onLayout }) {
  const ref = useRef(null);
  useMermaidReader(ref);
  useEffect(() => onLayout(), [onLayout, content, images]);

  const components = useMemo(() => ({
    ...summaryBlocks,
    img: ({ src = '', alt, title }) => <SummaryPreviewImage url={src} alt={alt} title={title} images={images} onAttach={onAttach} />,
  }), [images, onAttach]);

  return <div ref={ref}><ReactMarkdown components={components} urlTransform={summaryUrlTransform} remarkPlugins={[remarkMath, remarkGfm]} rehypePlugins={[rehypeKatex]}>{content}</ReactMarkdown></div>;
});
