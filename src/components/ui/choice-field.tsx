import { Select } from "radix-ui";
import { Check, ChevronDown } from "lucide-react";

export type Choice = readonly [string, string];
export function ChoiceField({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly Choice[];
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <Select.Root value={value} onValueChange={onChange}>
        <Select.Trigger id={id} data-slot="select-trigger">
          <Select.Value />
          <Select.Icon asChild>
            <ChevronDown />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            data-slot="select-content"
            data-choice=""
            position="popper"
            sideOffset={4}
          >
            <Select.Viewport>
              {options.map(([key, name]) => (
                <Select.Item data-slot="select-item" key={key} value={key}>
                  <Select.ItemIndicator data-slot="select-item-indicator">
                    <Check />
                  </Select.ItemIndicator>
                  <Select.ItemText>{name}</Select.ItemText>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
