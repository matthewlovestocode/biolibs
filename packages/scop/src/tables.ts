/**
 * The node types of the SCOP hierarchy and the ASTRAL cluster names, as `Bio.SCOP` lists them.
 *
 * SCOP classifies a structure through seven levels. A node's type is a two-letter code, and a domain
 * also carries the clustering it belongs to in ASTRAL — by percentage sequence identity, or by the
 * E-value at which two domains were still called similar.
 */

/**
 * What each two-letter node code means. SCOP may add further types.
 *
 * @example
 * ```ts
 * nodeCodeDict.sf;   // "superfamily"
 * ```
 */
export const nodeCodeDict: Readonly<Record<string, string>> = {
  cl: "class", cf: "fold", sf: "superfamily", fa: "family", dm: "protein", sp: "species", px: "domain",
};

/** {@link nodeCodeDict} the other way round, so that a method can take either spelling of a type. */
export const nodetypeToCode: Readonly<Record<string, string>> = {
  class: "cl", fold: "cf", superfamily: "sf", family: "fa", protein: "dm", species: "sp", domain: "px",
};

/** The node codes from the root down, which is the order a hierarchy is walked in. */
export const nodeCodeOrder: readonly string[] = ["ro", "cl", "cf", "sf", "fa", "dm", "sp", "px"];

/** The percentage sequence identities ASTRAL clusters domains at. */
export const astralBibIds: readonly number[] = [10, 20, 25, 30, 35, 40, 50, 70, 90, 95, 100];

/** The E-values ASTRAL clusters domains at. */
export const astralEvs: readonly number[] = [
  10, 5, 1, 0.5, 0.1, 0.05, 0.01, 0.005, 0.001, 1e-4, 1e-5, 1e-10, 1e-15, 1e-20, 1e-25, 1e-50,
];

/** How each E-value is spelled in an ASTRAL file name. */
export const astralEvToFile: ReadonlyMap<number, string> = new Map([
  [10, "e+1"], [5, "e+0,7"], [1, "e+0"], [0.5, "e-0,3"], [0.1, "e-1"], [0.05, "e-1,3"], [0.01, "e-2"],
  [0.005, "e-2,3"], [0.001, "e-3"], [1e-4, "e-4"], [1e-5, "e-5"], [1e-10, "e-10"], [1e-15, "e-15"],
  [1e-20, "e-20"], [1e-25, "e-25"], [1e-50, "e-50"],
]);

/** How each E-value is spelled as a column of the SQL `astral` table. */
export const astralEvToSql: ReadonlyMap<number, string> = new Map([
  [10, "e1"], [5, "e0_7"], [1, "e0"], [0.5, "e_0_3"], [0.1, "e_1"], [0.05, "e_1_3"], [0.01, "e_2"],
  [0.005, "e_2_3"], [0.001, "e_3"], [1e-4, "e_4"], [1e-5, "e_5"], [1e-10, "e_10"], [1e-15, "e_15"],
  [1e-20, "e_20"], [1e-25, "e_25"], [1e-50, "e_50"],
]);
