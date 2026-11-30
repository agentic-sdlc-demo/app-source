import { useEffect, useRef, useState, useId } from "react";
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
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLDivElement | null)[]>([]);
  const listboxId = useId();

  const starredLists = lists.filter((l) => l.starred);
  const unstarredLists = lists.filter((l) => !l.starred);
  const hasStarred = starredLists.length > 0;

  // Rendered lists ordering: Starred first (pinned), then unstarred.
  // If no starred lists exist, renders chronologically (lists as received).
  const orderedLists = hasStarred ? [...starredLists, ...unstarredLists] : lists;

  const activeIndex = orderedLists.findIndex((l) => l.id === activeListId);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(activeIndex >= 0 ? activeIndex : 0);

  useEffect(() => {
    if (!isOpen) {
      const idx = orderedLists.findIndex((l) => l.id === activeListId);
      setHighlightedIndex(idx >= 0 ? idx : 0);
    }
  }, [activeListId, orderedLists, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  const activeList = lists.find((l) => l.id === activeListId);

  const selectItem = (listId: string) => {
    onSelectList(listId);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setIsOpen(true);
        if (orderedLists.length > 0) {
          const newIdx = e.key === "ArrowUp" ? orderedLists.length - 1 : activeIndex >= 0 ? activeIndex : 0;
          setHighlightedIndex(newIdx);
          setTimeout(() => optionRefs.current[newIdx]?.focus(), 0);
        }
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (orderedLists.length === 0) return;
      const nextIdx = (highlightedIndex + 1) % orderedLists.length;
      setHighlightedIndex(nextIdx);
      optionRefs.current[nextIdx]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (orderedLists.length === 0) return;
      const prevIdx = (highlightedIndex - 1 + orderedLists.length) % orderedLists.length;
      setHighlightedIndex(prevIdx);
      optionRefs.current[prevIdx]?.focus();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (orderedLists[highlightedIndex]) {
        selectItem(orderedLists[highlightedIndex].id);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === "Tab") {
      setIsOpen(false);
    }
  };

  const renderOption = (list: List, index: number) => {
    const isSelected = list.id === activeListId;
    const isHighlighted = index === highlightedIndex;

    return (
      <div
        key={list.id}
        ref={(el) => {
          optionRefs.current[index] = el;
        }}
        id={`list-option-${list.id}`}
        role="option"
        tabIndex={-1}
        aria-selected={isSelected}
        className={`list-switcher-option ${isSelected ? "selected" : ""} ${isHighlighted ? "highlighted" : ""}`}
        onClick={() => selectItem(list.id)}
        onMouseEnter={() => setHighlightedIndex(index)}
        onKeyDown={handleKeyDown}
      >
        <span className="list-switcher-option-name">{list.name}</span>
        {list.starred && (
          <span className="star-badge" aria-hidden="true">
            ★
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="list-switcher" ref={containerRef} onKeyDown={handleKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={listboxId}
        aria-activedescendant={
          isOpen && orderedLists[highlightedIndex] ? `list-option-${orderedLists[highlightedIndex].id}` : undefined
        }
        disabled={disabled}
        className="list-switcher-trigger"
        onClick={() => {
          if (disabled) return;
          setIsOpen((prev) => {
            if (!prev) {
              const idx = orderedLists.findIndex((l) => l.id === activeListId);
              setHighlightedIndex(idx >= 0 ? idx : 0);
            }
            return !prev;
          });
        }}
      >
        <span className="list-switcher-current-name">
          {activeList ? activeList.name : "Select a list"}
        </span>
        <span className="list-switcher-arrow" aria-hidden="true">
          {isOpen ? "▲" : "▼"}
        </span>
      </button>

      {isOpen && (
        <div id={listboxId} role="listbox" className="list-switcher-dropdown" aria-label="Lists">
          {hasStarred ? (
            <>
              <div role="group" aria-label="Starred Lists">
                <div className="list-switcher-group-label">Starred</div>
                {starredLists.map((list) => {
                  const idx = orderedLists.findIndex((l) => l.id === list.id);
                  return renderOption(list, idx);
                })}
              </div>
              {unstarredLists.length > 0 && (
                <div role="group" aria-label="All Lists">
                  <div className="list-switcher-group-label">All Lists</div>
                  {unstarredLists.map((list) => {
                    const idx = orderedLists.findIndex((l) => l.id === list.id);
                    return renderOption(list, idx);
                  })}
                </div>
              )}
            </>
          ) : (
            orderedLists.map((list, idx) => renderOption(list, idx))
          )}
        </div>
      )}
    </div>
  );
}
