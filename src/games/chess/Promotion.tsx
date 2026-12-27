import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";

const PROMOTIONS = [
  ["q", "Queen"],
  ["r", "Rook"],
  ["b", "Bishop"],
  ["n", "Knight"],
] as const;

export function Promotion({
  open,
  color,
  onClose,
  onPick,
}: {
  open: boolean;
  color: "w" | "b";
  onClose: () => void;
  onPick: (piece: string) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Promote to">
      <div className="grid grid-cols-4 gap-3">
        {PROMOTIONS.map(([piece, name]) => (
          <Button
            key={piece}
            variant="card"
            aria-label={name}
            onClick={() => onPick(piece)}
            className="aspect-square h-auto rounded-lg p-0"
          >
            <img src={`/pieces/${color}${piece.toUpperCase()}.svg`} alt="" className="size-4/5" />
          </Button>
        ))}
      </div>
    </Sheet>
  );
}
