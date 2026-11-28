/**
 * Runs every code block in this package's README, so the published examples cannot drift.
 *
 * The README is the first thing anyone sees on npm, and an example that no longer works there is worse
 * than no example. Each `it` mirrors one section; the assertions are the outputs the README prints as
 * comments. Nothing here touches the network: where the README fetches, a stand-in replies.
 */
import { type DictionaryElement, EUTILS, EntrezRequest, ErrorElement, HTTPError, type ListElement, type Transport, ValidationError, buildRequest,
  clearRegisteredSchemas, efetch, esearch, formatIds, parse, quotePlus, read, registerDtd, settings, throttle, urlencode } from "@biolibs/entrez";
import { read as readSequence } from "@biolibs/seqio";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const GENBANK = `LOCUS       EU490707                  12 bp    DNA     linear   PLN 26-JUL-2016
DEFINITION  A made-up record standing in for the real one.
ACCESSION   EU490707
VERSION     EU490707.1
ORIGIN
        1 tcatttgggg at
//
`;

const defaults = { ...settings };
let sentRequests: EntrezRequest[] = [];

/** A transport that records the request and answers with fixed text. @param body - The reply. @param contentType - Its type. @returns The transport. */
const replying = (body: string, contentType = "text/plain"): Transport => async (request) => {
  sentRequests.push(request);
  return { url: request.fullUrl, contentType, body: new TextEncoder().encode(body) };
};

beforeEach(() => {
  sentRequests = [];
  settings.email = "a.n.other@example.com";
  settings.now = () => 1000;
  settings.sleep = async () => {};
});
afterEach(() => {
  Object.assign(settings, defaults);
  throttle.previous = 0;
});

describe("README: say who you are", () => {
  it("has Biopython's defaults", () => {
    Object.assign(settings, defaults);
    expect(settings.email).toBeNull();
    expect(settings.tool).toBe("biopython");
    expect(settings.apiKey).toBeNull();
  });
});

describe("README: fetching a record", () => {
  it("returns text that seqio reads", async () => {
    settings.transport = replying(GENBANK);
    const handle = await efetch("nucleotide", { id: "EU490707", rettype: "gb", retmode: "text" });
    expect(handle.url).toBe(sentRequests[0]!.fullUrl);
    expect(handle.text).toBe(true);
    expect(readSequence(handle.readText(), "genbank").id).toBe("EU490707.1");
    expect(handle.read()).toBe(GENBANK);
    expect(handle.bytes).toBeInstanceOf(Uint8Array);
  });
});

describe("README: searching", () => {
  it("sends the query and returns XML as bytes", async () => {
    settings.transport = replying("<eSearchResult/>", "text/xml");
    const handle = await esearch("nucleotide", "Opuntia[orgn] AND rpl16", { retmax: 5, idtype: "acc" });
    expect(handle.readText()).toBe("<eSearchResult/>");
    expect(handle.read()).toBeInstanceOf(Uint8Array);
    expect(sentRequests[0]!.fullUrl).toBe(
      `${EUTILS}esearch.fcgi?db=nucleotide&term=Opuntia%5Borgn%5D+AND+rpl16&retmax=5&idtype=acc&tool=biopython&email=a.n.other%40example.com`,
    );
  });
});

const ESEARCH = `<?xml version="1.0" encoding="UTF-8" ?>
<!DOCTYPE eSearchResult PUBLIC "-//NLM//DTD esearch 20060628//EN" "https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20060628/esearch.dtd">
<eSearchResult><Count>3</Count><RetMax>3</RetMax><RetStart>0</RetStart><IdList>
<Id>19304878</Id>
<Id>18606172</Id>
<Id>16403221</Id>
</IdList></eSearchResult>
`;
const TAXA = `<?xml version="1.0" ?>
<!DOCTYPE TaxaSet PUBLIC "-//NLM//DTD Taxon, 14th January 2002//EN" "https://www.ncbi.nlm.nih.gov/entrez/query/DTD/taxon.dtd">
<TaxaSet><Taxon><TaxId>9615</TaxId><ScientificName>Canis lupus familiaris</ScientificName></Taxon>
<Taxon><TaxId>9685</TaxId><ScientificName>Felis catus</ScientificName></Taxon></TaxaSet>
`;

describe("README: reading the XML back", () => {
  afterEach(() => clearRegisteredSchemas());

  it("reads a search result into a dictionary, each piece knowing its element", async () => {
    settings.transport = replying(ESEARCH, "text/xml");
    const handle = await esearch("pubmed", "biopython[title]", { retmax: 3 });
    const record = read(handle) as DictionaryElement;
    expect(record.get("Count")?.toString()).toBe("3");
    expect((record.get("IdList") as ListElement).map(String)).toEqual(["19304878", "18606172", "16403221"]);
    expect(record.repr()).toBe("{'Count': '3', 'RetMax': '3', 'RetStart': '0', 'IdList': ['19304878', '18606172', '16403221']}");
    const ids = record.get("IdList") as ListElement;
    expect(ids.tag).toBe("IdList");
    expect(ids[0]!.tag).toBe("Id");
    expect(ids[0]!.attributes).toEqual(new Map());
  });

  it("parses a list of records one at a time", async () => {
    settings.transport = replying(TAXA, "text/xml");
    const handle = await efetch("taxonomy", { id: "9615,9685", retmode: "xml" });
    const names: string[] = [];
    for (const record of parse(handle)) names.push(String((record as DictionaryElement).get("ScientificName")));
    expect(names).toEqual(["Canis lupus familiaris", "Felis catus"]);
  });

  it("takes Biopython's three options", () => {
    const bytes = (xml: string) => new TextEncoder().encode(xml);
    const unknown = bytes(ESEARCH.replace("<Count>3</Count>", "<Count>3</Count><Novel>x &amp; y</Novel>"));
    expect(() => read(unknown)).toThrow(ValidationError);
    expect((read(unknown, { validate: false }) as DictionaryElement).has("Novel")).toBe(false);
    const escaped = read(bytes(ESEARCH.replace("<Count>3</Count>", "<Count>3 &lt; 4</Count>")), { escape: true }) as DictionaryElement;
    expect(escaped.get("Count")?.toString()).toBe("3 &lt; 4");
    const failed = bytes(ESEARCH.replace("<Count>3</Count>", "<ERROR>Empty term</ERROR>"));
    expect(() => read(failed)).toThrow("Empty term");
    expect((read(failed, { ignoreErrors: true }) as DictionaryElement).get("ERROR")).toBeInstanceOf(ErrorElement);
  });

  it("reads a document whose DTD has been registered, and refuses one from elsewhere", () => {
    const xml = '<?xml version="1.0"?><!DOCTYPE Result SYSTEM "https://www.ncbi.nlm.nih.gov/dtd/mine.dtd"><Result><Id>1</Id><Id>2</Id></Result>';
    expect(() => read(new TextEncoder().encode(xml))).toThrow("Failed to access mine.dtd at https://www.ncbi.nlm.nih.gov/dtd/mine.dtd");
    registerDtd("mine.dtd", "<!ELEMENT Result (Id*)> <!ELEMENT Id (#PCDATA)>");
    expect(read(new TextEncoder().encode(xml)).repr()).toBe("['1', '2']");
    expect(() => read(new TextEncoder().encode(xml.replace("https://", "http://")))).toThrow("Expected secure URL to NCBI, found 'http://www.ncbi.nlm.nih.gov/dtd/mine.dtd'");
  });
});

describe("README: the request, without sending it", () => {
  it("builds a GET", () => {
    const request = buildRequest(`${EUTILS}esearch.fcgi`, { db: "pubmed", term: "biopython[title]", retmax: 20 });
    expect(request.method).toBe("GET");
    expect(request.fullUrl).toBe(
      "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=biopython%5Btitle%5D&retmax=20&tool=biopython&email=a.n.other%40example.com",
    );
  });

  it("switches to POST for a long list of identifiers", () => {
    const ids = Array.from({ length: 200 }, (_, i) => 1000 + i);
    const big = buildRequest(`${EUTILS}efetch.fcgi`, { db: "nucleotide", id: ids });
    expect(big.method).toBe("POST");
    expect(big.fullUrl).toBe(`${EUTILS}efetch.fcgi`);
    expect(new TextDecoder().decode(big.data!).slice(0, 30)).toBe("db=nucleotide&id=1000%2C1001%2");
    expect(buildRequest(`${EUTILS}efetch.fcgi`, { db: "nucleotide", id: ids.slice(0, 50) }).method).toBe("GET");
  });
});

describe("README: identifiers", () => {
  it("joins and tidies them", () => {
    expect(formatIds(19304878)).toBe("19304878");
    expect(formatIds(" 1 , 2 ,3 ")).toBe("1,2,3");
    expect(formatIds(["EU490707", 19304878])).toBe("EU490707,19304878");
  });

  it("repeats id for elink", () => {
    const url = buildRequest(`${EUTILS}elink.fcgi`, { dbfrom: "protein", db: "gene", id: ["15718680", "157427902"] }, null, false, false).fullUrl;
    expect(url).toBe(`${EUTILS}elink.fcgi?dbfrom=protein&db=gene&id=15718680&id=157427902&tool=biopython&email=a.n.other%40example.com`);
  });
});

describe("README: URL encoding", () => {
  it("matches Python's urlencode", () => {
    expect(quotePlus("Opuntia[orgn] AND rpl16")).toBe("Opuntia%5Borgn%5D+AND+rpl16");
    expect(quotePlus("it's (here)!*~")).toBe("it%27s+%28here%29%21%2A~");
    expect(quotePlus("日本")).toBe("%E6%97%A5%E6%9C%AC");
    expect(urlencode(new Map<string, unknown>([["id", [1, 2]], ["usehistory", true], ["retmax", null]]))).toBe(
      "id=1&id=2&usehistory=True&retmax=None",
    );
  });
});

describe("README: pacing and retries", () => {
  it("has Biopython's retry policy, and reports a failure as HTTPError", async () => {
    expect(settings.maxTries).toBe(3);
    expect(settings.sleepBetweenTries).toBe(15);
    let attempts = 0;
    settings.transport = async (request) => {
      attempts++;
      throw new HTTPError(request.fullUrl, 429, "Too Many Requests");
    };
    const error = await efetch("nucleotide", { id: "EU490707", rettype: "gb", retmode: "text" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HTTPError);
    expect((error as HTTPError).code).toBe(429);
    expect((error as HTTPError).message).toBe("HTTP Error 429: Too Many Requests");
    expect(attempts).toBe(3);
  });
});

describe("README: replacing the network", () => {
  it("uses the transport it is given", async () => {
    const canned: Transport = async (request) => ({
      url: request.fullUrl,
      contentType: "text/plain",
      body: new TextEncoder().encode(">made-up record\nACGT\n"),
    });
    settings.transport = canned;
    const handle = await efetch("nucleotide", { id: "anything", rettype: "fasta", retmode: "text" });
    expect(handle.readText()).toBe(">made-up record\nACGT\n");
  });
});
