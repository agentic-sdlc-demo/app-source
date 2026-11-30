import React, { useState } from "react";
import { List } from "../api/client";

export interface ListStarToggleProps {
  list: List;
  onToggle: (id: string, nextStarred: boolean) => Promise<void>;
  disabled?: boolean;
}

export function ListStarToggle({
  list,
  onToggle,
  disabled = false,
}: ListStarToggleProps): JSX.Element {
  const [inFlight, setInFlight] = useState(false);
  const isDisabled = disabled || inFlight;

  const handleClick = async () => {
    if (isDisabled) return;
    setInFlight(true);
    try {
      await onToggle(list.id, !list.starred);
    } finally {
      setInFlight(false);
    }
  };

  const label = list.starred ? `Unstar ${list.name}` : `Star ${list.name}`;

  return (
    <button
      type="button"
      className={`star-toggle-btn${list.starred ? " starred" : ""}`}
      aria-label={label}
      title={label}
      disabled={isDisabled}
      onClick={handleClick}
    >
      <span aria-hidden="true">{list.starred ? "★" : "☆"}</span>
    </button>
  );
}
