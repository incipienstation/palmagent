import { densities, type Density } from "./tokens/foundations";
import { Inline, Text } from "./primitives/layout";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";

export function DensityPicker({ value, onChange }: { value: Density; onChange(value: Density): void }) {
  return <Inline wrap className="justify-between">
    <Text variant="control">Row density</Text>
    <Select value={value} onValueChange={next => {
      const density = densities.find(d => d === next);
      if (density) onChange(density);
    }}>
      <SelectTrigger aria-label="Row density" className="w-fit min-w-36"><SelectValue /></SelectTrigger>
      <SelectContent>
        {densities.map(d => <SelectItem key={d} value={d}>{d[0].toUpperCase() + d.slice(1)}</SelectItem>)}
      </SelectContent>
    </Select>
  </Inline>;
}
