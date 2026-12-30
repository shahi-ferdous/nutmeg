"use client";

import type { ReactNode } from "react";
import { ChevronDownIcon, FilterIcon, XIcon } from "lucide-react";
import { UserAvatar } from "@/components/app/user-avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  NO_TYPE,
  UNASSIGNED,
  isFilterActive,
  type TaskFilter,
} from "@/lib/task-filters";
import { cn } from "@/lib/utils";
import type { TaskType } from "@/server/db/schema";
import type { BoardMember } from "@/components/board/board";

type Option = { value: string; label: string; icon: ReactNode };

function toggle(list: string[], value: string): string[] {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

function FilterMenu({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: Option[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const active = selected.length > 0;
  const summary =
    selected.length === 1
      ? (options.find((o) => o.value === selected[0])?.label ?? "1")
      : `${selected.length}`;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            "max-w-52 gap-1.5",
            active && "border-primary/50 bg-primary/5 text-foreground",
          )}
        >
          <span className="text-muted-foreground">{label}</span>
          {active ? (
            <span className="truncate font-medium">{summary}</span>
          ) : null}
          <ChevronDownIcon className="size-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-60 gap-1 p-1.5">
        <div className="thin-scrollbar flex max-h-72 flex-col overflow-y-auto">
          {options.map((option) => {
            const checked = selected.includes(option.value);
            const id = `filter-${label}-${option.value}`;
            return (
              <label
                key={option.value}
                htmlFor={id}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted"
              >
                <Checkbox
                  id={id}
                  checked={checked}
                  onCheckedChange={() =>
                    onChange(toggle(selected, option.value))
                  }
                />
                {option.icon}
                <span className="truncate">{option.label}</span>
              </label>
            );
          })}
        </div>
        {active ? (
          <Button
            variant="ghost"
            size="sm"
            className="justify-start text-muted-foreground"
            onClick={() => onChange([])}
          >
            Clear {label.toLowerCase()}
          </Button>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

export function TaskFilters({
  filter,
  onChange,
  taskTypes,
  members,
  currentUserId,
}: {
  filter: TaskFilter;
  onChange: (next: TaskFilter) => void;
  taskTypes: TaskType[];
  members: BoardMember[];
  currentUserId: string;
}) {
  const typeOptions: Option[] = [
    ...taskTypes.map((type) => ({
      value: type.id,
      label: type.name,
      icon: (
        <span
          className="size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: type.color }}
        />
      ),
    })),
    {
      value: NO_TYPE,
      label: "No type",
      icon: (
        <span className="size-2.5 shrink-0 rounded-full border border-dashed border-muted-foreground" />
      ),
    },
  ];

  // You first, then everyone else alphabetically, then "Unassigned".
  const sorted = [...members].sort((a, b) =>
    a.userId === currentUserId
      ? -1
      : b.userId === currentUserId
        ? 1
        : a.name.localeCompare(b.name),
  );
  const assigneeOptions: Option[] = [
    ...sorted.map((member) => ({
      value: member.userId,
      label:
        member.userId === currentUserId ? `${member.name} (you)` : member.name,
      icon: (
        <UserAvatar
          userId={member.userId}
          name={member.name}
          image={member.image}
          className="size-5"
          fallbackClassName="text-[9px]"
        />
      ),
    })),
    {
      value: UNASSIGNED,
      label: "Unassigned",
      icon: (
        <span className="size-5 shrink-0 rounded-full border border-dashed border-muted-foreground" />
      ),
    },
  ];

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <FilterIcon className="hidden size-3.5 shrink-0 text-muted-foreground sm:block" />
      <FilterMenu
        label="Type"
        options={typeOptions}
        selected={filter.types}
        onChange={(types) => onChange({ ...filter, types })}
      />
      <FilterMenu
        label="Assignee"
        options={assigneeOptions}
        selected={filter.assignees}
        onChange={(assignees) => onChange({ ...filter, assignees })}
      />
      {isFilterActive(filter) ? (
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          onClick={() => onChange({ types: [], assignees: [] })}
        >
          <XIcon />
          <span className="hidden sm:inline">Clear</span>
        </Button>
      ) : null}
    </div>
  );
}
