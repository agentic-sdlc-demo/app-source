import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FilterBar, Filters } from "../src/components/FilterBar";

describe("FilterBar", () => {
  it("renders Starred filter chip and toggles it on and off", () => {
    const onChange = vi.fn();
    const filters: Filters = {};

    const { rerender } = render(<FilterBar filters={filters} onChange={onChange} />);
    const starredBtn = screen.getByRole("button", { name: "Starred" });
    expect(starredBtn).toBeInTheDocument();
    expect(starredBtn).not.toHaveClass("active");

    fireEvent.click(starredBtn);
    expect(onChange).toHaveBeenCalledWith({ starred: true });

    rerender(<FilterBar filters={{ starred: true }} onChange={onChange} />);
    const activeStarredBtn = screen.getByRole("button", { name: "Starred" });
    expect(activeStarredBtn).toHaveClass("active");

    fireEvent.click(activeStarredBtn);
    expect(onChange).toHaveBeenCalledWith({ starred: undefined });
  });
});
