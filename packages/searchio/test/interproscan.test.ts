/**
 * Replays the golden cases for Bio.SearchIO's reader of InterProScan's XML
 * (reference/golden/gen_searchio_interproscan_cases.py), through the replay every format shares.
 */
import { replay } from "./replay.js";

replay("interproscan", "Bio.SearchIO interproscan format (golden)");
