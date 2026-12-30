import main from "./main.en.json" with { type: "json" };
import booking from "./booking.en.json" with { type: "json" };
import staff from "./staff.en.json" with { type: "json" };
import service from "./service.en.json" with { type: "json" };
// Later tables take precedence, as in the original merged catalogue.
export const tables: Record<string, string>[] = [service, booking, staff, main];
