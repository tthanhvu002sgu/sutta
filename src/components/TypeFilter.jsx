import { typeLabels } from '../data/contentType';

export default function TypeFilter({ value, onChange }) {
  return (
    <div className="segmented-control type-filter" role="group" aria-label="Lọc theo loại">
      {Object.entries({ all: 'Tất cả', ...typeLabels }).map(([type, label]) => (
        <button key={type} type="button" aria-pressed={value === type}
          className={`segmented-option${value === type ? ' active' : ''}`}
          onClick={() => onChange(type)}>
          {label}
        </button>
      ))}
    </div>
  );
}
