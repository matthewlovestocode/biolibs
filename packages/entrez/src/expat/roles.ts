/**
 * The grammar of a DTD: a port of expat's `xmlrole.c`.
 *
 * Expat reads a prolog with a small state machine. Each state is a function that looks at one token and says
 * what part it plays — an element's name, the start of a group, the value of an entity — and which state comes
 * next. Anything a state does not expect is a syntax error at that token. The states and their names are kept
 * as expat has them, so that the two can be read side by side.
 */
import type { Tok } from "./prolog-tok.js";

/** The part a token plays in a declaration. */
export type Role =
  | "error" | "none" | "textDecl" | "pi" | "comment" | "instanceStart"
  | "doctypeName" | "doctypePublicId" | "doctypeSystemId" | "doctypeInternalSubset" | "doctypeClose"
  | "generalEntityName" | "paramEntityName" | "entityValue" | "entityPublicId" | "entitySystemId" | "entityComplete" | "entityNotationName"
  | "notationName" | "notationPublicId" | "notationSystemId" | "notationNoSystemId"
  | "attlistElementName" | "attributeName" | "attributeType" | "attributeEnumValue" | "attributeNotationValue"
  | "impliedAttributeValue" | "requiredAttributeValue" | "defaultAttributeValue" | "fixedAttributeValue"
  | "elementName" | "contentAny" | "contentEmpty" | "contentPcdata" | "groupOpen" | "groupClose" | "groupCloseRep"
  | "groupCloseOpt" | "groupClosePlus" | "groupChoice" | "groupSequence" | "contentElement" | "contentElementRep"
  | "contentElementOpt" | "contentElementPlus" | "paramEntityRef" | "innerParamEntityRef" | "ignoreSect";

/** The states, named as in `xmlrole.c`. */
export type Handler =
  | "doctype0" | "doctype1" | "doctype2" | "doctype3" | "doctype4" | "doctype5" | "prolog2" | "internalSubset"
  | "externalSubset0" | "externalSubset1" | "condSect0" | "condSect1" | "condSect2"
  | "entity0" | "entity1" | "entity2" | "entity3" | "entity4" | "entity5" | "entity6" | "entity7" | "entity8" | "entity9" | "entity10"
  | "notation0" | "notation1" | "notation2" | "notation3" | "notation4"
  | "attlist0" | "attlist1" | "attlist2" | "attlist3" | "attlist4" | "attlist5" | "attlist6" | "attlist7" | "attlist8" | "attlist9"
  | "element0" | "element1" | "element2" | "element3" | "element4" | "element5" | "element6" | "element7"
  | "declClose" | "error";

/** The attribute types that are a single keyword. */
const ATTRIBUTE_TYPES = ["CDATA", "ID", "IDREF", "IDREFS", "ENTITY", "ENTITIES", "NMTOKEN", "NMTOKENS"];

/** Where a prolog has got to. */
export class PrologState {
  /** The state: what the next token is read as. */
  handler: Handler;
  /** How deep in a content model's groups the reading is. */
  level = 0;
  /** How many `INCLUDE` sections are open. */
  includeLevel = 0;

  /**
   * @param documentEntity - True for a document's own prolog, false for an external subset or entity. Inside
   *   the document a parameter entity may only be referred to between declarations.
   * @param start - The state to begin in.
   */
  constructor(readonly documentEntity: boolean, start: Handler) {
    this.handler = start;
  }

  /** The state between declarations, which depends on whose subset this is. */
  private top(): Handler {
    return this.documentEntity ? "internalSubset" : "externalSubset1";
  }

  /** What every state does with a token it has no use for. */
  private common(tok: Tok): Role {
    if (!this.documentEntity && tok === "paramEntityRef") return "innerParamEntityRef";
    this.handler = "error";
    return "error";
  }

  /** Move to a state and report a role: the two things a transition does. */
  private go(next: Handler, role: Role = "none"): Role {
    this.handler = next;
    return role;
  }

  /**
   * Read one token.
   *
   * @param tok - The token.
   * @param word - Its text: the name for a name, the keyword without `<!` for a declaration's opening, the
   *   keyword without `#` for a pound name.
   * @returns The part it plays, or `error` when the state does not allow it.
   */
  tokenRole(tok: Tok, word: string): Role {
    const name = tok === "name";
    const nameish = name || tok === "prefixedName";
    if (this.handler === "error") return "none";
    if (this.handler === "externalSubset0") {
      this.handler = "externalSubset1";
      if (tok === "xmlDecl") return "textDecl";
    }
    if (tok === "s") return "none";
    switch (this.handler) {
      case "doctype0": if (nameish) return this.go("doctype1", "doctypeName"); break;
      case "doctype1":
        if (tok === "openBracket") return this.go("internalSubset", "doctypeInternalSubset");
        if (tok === "declClose") return this.go("prolog2", "doctypeClose");
        if (name && word === "SYSTEM") return this.go("doctype3");
        if (name && word === "PUBLIC") return this.go("doctype2");
        break;
      case "doctype2": if (tok === "literal") return this.go("doctype3", "doctypePublicId"); break;
      case "doctype3": if (tok === "literal") return this.go("doctype4", "doctypeSystemId"); break;
      case "doctype4":
        if (tok === "openBracket") return this.go("internalSubset", "doctypeInternalSubset");
        if (tok === "declClose") return this.go("prolog2", "doctypeClose");
        break;
      case "doctype5": if (tok === "declClose") return this.go("prolog2", "doctypeClose"); break;
      case "externalSubset1":
        if (tok === "condSectOpen") return this.go("condSect0");
        if (tok === "condSectClose") {
          if (this.includeLevel === 0) break;
          this.includeLevel -= 1;
          return "none";
        }
        if (tok === "closeBracket") break;
        if (tok === "none") {
          if (this.includeLevel > 0) break;
          return "none";
        }
        return this.subset(tok, word);
      case "internalSubset": return this.subset(tok, word);
      case "condSect0":
        if (name && word === "INCLUDE") return this.go("condSect1");
        if (name && word === "IGNORE") return this.go("condSect2");
        break;
      case "condSect1":
        if (tok === "openBracket") { this.includeLevel += 1; return this.go("externalSubset1"); }
        break;
      case "condSect2": if (tok === "openBracket") return this.go("externalSubset1", "ignoreSect"); break;
      case "entity0":
        if (tok === "percent") return this.go("entity1");
        if (name) return this.go("entity2", "generalEntityName");
        break;
      case "entity1": if (name) return this.go("entity7", "paramEntityName"); break;
      case "entity2": case "entity7": {
        const param = this.handler === "entity7";
        if (name && word === "SYSTEM") return this.go(param ? "entity9" : "entity4");
        if (name && word === "PUBLIC") return this.go(param ? "entity8" : "entity3");
        if (tok === "literal") return this.go("declClose", "entityValue");
        break;
      }
      case "entity3": if (tok === "literal") return this.go("entity4", "entityPublicId"); break;
      case "entity4": if (tok === "literal") return this.go("entity5", "entitySystemId"); break;
      case "entity5":
        if (tok === "declClose") return this.go(this.top(), "entityComplete");
        if (name && word === "NDATA") return this.go("entity6");
        break;
      case "entity6": if (name) return this.go("declClose", "entityNotationName"); break;
      case "entity8": if (tok === "literal") return this.go("entity9", "entityPublicId"); break;
      case "entity9": if (tok === "literal") return this.go("entity10", "entitySystemId"); break;
      case "entity10": if (tok === "declClose") return this.go(this.top(), "entityComplete"); break;
      case "notation0": if (name) return this.go("notation1", "notationName"); break;
      case "notation1":
        if (name && word === "SYSTEM") return this.go("notation3");
        if (name && word === "PUBLIC") return this.go("notation2");
        break;
      case "notation2": if (tok === "literal") return this.go("notation4", "notationPublicId"); break;
      case "notation3": if (tok === "literal") return this.go("declClose", "notationSystemId"); break;
      case "notation4":
        if (tok === "literal") return this.go("declClose", "notationSystemId");
        if (tok === "declClose") return this.go(this.top(), "notationNoSystemId");
        break;
      case "attlist0": if (nameish) return this.go("attlist1", "attlistElementName"); break;
      case "attlist1":
        if (tok === "declClose") return this.go(this.top());
        if (nameish) return this.go("attlist2", "attributeName");
        break;
      case "attlist2":
        if (name && ATTRIBUTE_TYPES.includes(word)) return this.go("attlist8", "attributeType");
        if (name && word === "NOTATION") return this.go("attlist5");
        if (tok === "openParen") return this.go("attlist3");
        break;
      case "attlist3": if (nameish || tok === "nmtoken") return this.go("attlist4", "attributeEnumValue"); break;
      case "attlist4":
        if (tok === "closeParen") return this.go("attlist8");
        if (tok === "or") return this.go("attlist3");
        break;
      case "attlist5": if (tok === "openParen") return this.go("attlist6"); break;
      case "attlist6": if (name) return this.go("attlist7", "attributeNotationValue"); break;
      case "attlist7":
        if (tok === "closeParen") return this.go("attlist8");
        if (tok === "or") return this.go("attlist6");
        break;
      case "attlist8":
        if (tok === "poundName") {
          if (word === "IMPLIED") return this.go("attlist1", "impliedAttributeValue");
          if (word === "REQUIRED") return this.go("attlist1", "requiredAttributeValue");
          if (word === "FIXED") return this.go("attlist9");
          break;
        }
        if (tok === "literal") return this.go("attlist1", "defaultAttributeValue");
        break;
      case "attlist9": if (tok === "literal") return this.go("attlist1", "fixedAttributeValue"); break;
      case "element0": if (nameish) return this.go("element1", "elementName"); break;
      case "element1":
        if (name && word === "EMPTY") return this.go("declClose", "contentEmpty");
        if (name && word === "ANY") return this.go("declClose", "contentAny");
        if (tok === "openParen") { this.level = 1; return this.go("element2", "groupOpen"); }
        break;
      case "element2":
        if (tok === "poundName" && word === "PCDATA") return this.go("element3", "contentPcdata");
        if (tok === "openParen") { this.level = 2; return this.go("element6", "groupOpen"); }
        return this.particle(tok);
      case "element3":
        if (tok === "closeParen") return this.go("declClose", "groupClose");
        if (tok === "closeParenAsterisk") return this.go("declClose", "groupCloseRep");
        if (tok === "or") return this.go("element4");
        break;
      case "element4": if (nameish) return this.go("element5", "contentElement"); break;
      case "element5":
        if (tok === "closeParenAsterisk") return this.go("declClose", "groupCloseRep");
        if (tok === "or") return this.go("element4");
        break;
      case "element6":
        if (tok === "openParen") { this.level += 1; return "groupOpen"; }
        return this.particle(tok);
      case "element7": {
        const close: Partial<Record<Tok, Role>> = { closeParen: "groupClose", closeParenAsterisk: "groupCloseRep", closeParenQuestion: "groupCloseOpt", closeParenPlus: "groupClosePlus" };
        const role = close[tok];
        if (role !== undefined) {
          this.level -= 1;
          if (this.level === 0) this.handler = "declClose";
          return role;
        }
        if (tok === "comma") return this.go("element6", "groupSequence");
        if (tok === "or") return this.go("element6", "groupChoice");
        break;
      }
      case "declClose": if (tok === "declClose") return this.go(this.top()); break;
      default: break;
    }
    return this.common(tok);
  }

  /** A name inside a content model, with whatever quantifier is attached to it. */
  private particle(tok: Tok): Role {
    if (tok === "name" || tok === "prefixedName") return this.go("element7", "contentElement");
    if (tok === "nameQuestion") return this.go("element7", "contentElementOpt");
    if (tok === "nameAsterisk") return this.go("element7", "contentElementRep");
    if (tok === "namePlus") return this.go("element7", "contentElementPlus");
    return this.common(tok);
  }

  /** What may stand between declarations, in either subset. */
  private subset(tok: Tok, word: string): Role {
    switch (tok) {
      case "declOpen":
        if (word === "ENTITY") return this.go("entity0");
        if (word === "ATTLIST") return this.go("attlist0");
        if (word === "ELEMENT") return this.go("element0");
        if (word === "NOTATION") return this.go("notation0");
        break;
      case "pi": return "pi";
      case "comment": return "comment";
      case "paramEntityRef": return "paramEntityRef";
      case "closeBracket": return this.go("doctype5");
      case "none": return "none";
      default: break;
    }
    return this.common(tok);
  }
}
