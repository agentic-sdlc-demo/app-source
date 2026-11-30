import React, { useEffect, useRef, useState } from "react";
import { List } from "../api/client";

export interface ListSwitcherProps {
  lists: List[];
  activeListId: string | null;
  onSelectList: (id: string) => void;
  disabled?: boolean;
}

export function ListSwitcher({
  lists,
  activeListId,
  onSelectList,
  disabled = false,
}: ListSwitcherProps): JSX.Element {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const activeList = lists.find((l) => l.id === activeListId);

  const hasStarred = lists.some((l) => l.starred);
  const starredLists = lists.filter((l) => l.starred);
  const unstarredLists = lists.filter((l) => !l.starred);
  const chronologicalLists = [...lists].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const flatOptions = hasStarred ? [...starredLists, ...unstarredLists] : chronologicalLists;

  useEffect(() => {
    if (!isOpen) return;
    const activeIdx = flatOptions.findIndex((l) => l.id === activeListId);
    setHighlightedIndex(activeIdx >= 0 ? activeIdx : 0);
  }, [isOpen, activeListId, flatOptions]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  const handleToggle = () => {
    if (disabled) return;
    setIsOpen((prev) => !prev);
  };

  const handleSelect = (id: string) => {
    onSelectList(id);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setIsOpen(true);
        const activeIdx = flatOptions.findIndex((l) => l.id === activeListId);
        setHighlightedIndex(activeIdx >= 0 ? activeIdx : 0);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) => (flatOptions.length === 0 ? 0 : (prev + 1) % flatOptions.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        flatOptions.length === 0 ? 0 : (prev - 1 + flatOptions.length) % flatOptions.length,
      );
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (flatOptions[highlightedIndex]) {
        handleSelect(flatOptions[highlightedIndex].id);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === "Tab") {
      setIsOpen(false);
    }
  };

  const renderOption = (item: List) => {
    const isSelected = item.id === activeListId;
    const isHighlighted = flatOptions[highlightedIndex]?.id === item.id;
    return (
      <div
        key={item.id}
        id={`option-${item.id}`}
        role="option"
        aria-selected={isSelected}
        className={`list-switcher-option${isSelected ? " selected" : ""}${
          isHighlighted ? " highlighted" : ""
        }`}
        onClick={() => handleSelect(item.id)}
        onMouseEnter={() => {
          const idx = flatOptions.findIndex((opt) => opt.id === item.id);
          if (idx !== -1) setHighlightedIndex(idx);
        }}
      >
        <span className="list-option-name">{item.name}</span>
        {item.starred && (
          <span className="star-badge" aria-hidden="true">
            ★
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="list-switcher" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className="list-switcher-trigger"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? "list-switcher-listbox" : undefined}
        aria-activedescendant={
          isOpen && flatOptions[highlightedIndex] ? `option-${flatOptions[highlightedIndex].id}` : undefined
        }
        disabled={disabled}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
      >
        <span className="active-list-name">{activeList ? activeList.name : "Select a list"}</span>
        <span className="list-switcher-arrow" aria-hidden="true">
          ▾
        </span>
      </button>

      {isOpen && (
        <div
          id="list-switcher-listbox"
          role="listbox"
          aria-label="Task lists"
          className="list-switcher-dropdown"
        >
          {hasStarred ? (
            <>
              <div role="group" aria-label="Starred Lists" className="list-switcher-group">
                <div className="list-switcher-group-label" aria-hidden="true">
                  Starred
                </div>
                {starredLists.map((item) => renderOption(item))}
              </div>
              {unstarredLists.length > 0 && (
                <div role="group" aria-label="All Lists" className="list-switcher-group">
                  <div className="list-switcher-group-label" aria-hidden="true">
                    All Lists
                  </div>
                  {unstarredLists.map((item) => renderOption(item))}
                </div>
              )}
            </>
          ) : (
            chronologicalLists.map((item) => renderOption(item))
          )}
        </div>
      )}
    </div>
  );
}
