import { useState } from "react";
import { List } from "../api/client";

export interface ListStarToggleProps {
  list: List;
  onToggle: (id: string, nextStarred: boolean) => Promise<void>;
  disabled?: boolean;
}

export function ListStarToggle({ list, onToggle, disabled = false }: ListStarToggleProps): JSX.Element {
  const [loading, setLoading] = useState(false);
  const isDisabled = disabled || loading;

  const handleClick = async () => {
    if (isDisabled) return;
    setLoading(true);
    try {
      await onToggle(list.id, !list.starred);
    } finally {
      setLoading(false);
    }
  };

  const label = list.starred ? `Unstar ${list.name}` : `Star ${list.name}`;

  return (
    <button
      type="button"
      className="list-star-toggle"
      aria-label={label}
      disabled={isDisabled}
      onClick={handleClick}
      data-starred={list.starred ? "true" : "false"}
    >
      {list.starred ? (
        <svg
          aria-hidden="true"
          className="star-icon filled"
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="1"
        >
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      ) : (
        <svg
          aria-hidden="true"
          className="star-icon outline"
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      )}
    </button>
  );
}
