/**
 * Replays the golden cases for Bio.SearchIO's reader of HHsuite's report
 * (reference/golden/gen_searchio_hhsuite_cases.py), through the replay every format shares.
 */
import { replay } from "./replay.js";

replay("hhsuite", "Bio.SearchIO hhsuite format (golden)");
