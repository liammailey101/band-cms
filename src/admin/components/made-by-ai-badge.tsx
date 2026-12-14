import { Badge } from "../ui/badge";

/** Content the AI site creator wrote in a Design session (#214), for a person to check before it is published. */
export function MadeByAiBadge() {
  return (
    <Badge variant="outline" className="ml-2">
      Written by AI
    </Badge>
  );
}
