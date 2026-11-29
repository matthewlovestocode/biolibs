/**
 * Replays the golden cases for Bio.SearchIO's BLAT format, PSL and PSLX
 * (reference/golden/gen_searchio_blat_cases.py), through the replay every format shares.
 */
import { replay } from "./replay.js";

replay("blat", "Bio.SearchIO BLAT format (golden)");
