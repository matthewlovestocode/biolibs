"""Golden cases for Bio.Entrez.read and Bio.Entrez.parse -> packages/entrez/test/golden/entrez-parser.json

Bio.Entrez.Parser turns the XML the E-utilities return into lists, dictionaries, strings and integers, deciding
which is which from the DTD each document names. The cases here are documents of every kind the E-utilities
produce, and of every kind of wrong: what Biopython returns for each is recorded in full — every element with
its tag, attributes and key, and the repr of the whole — or the exception it raises, with its message.

No case touches the network. Biopython downloads a DTD it does not have; the port cannot, so `urlopen` is
replaced here by one that fails, which is what an offline Biopython does and what the port does always. The
local cache directory is switched off for the same reason: the answers must not depend on what this machine
happens to have downloaded before.

  docs      hand-written documents, each read and parsed under every combination of options that matters
  fuzz      good documents broken one character at a time, or cut short
  blocks    long documents, for `parse`, which reads 1,024 bytes at a time and yields as it goes
  bundled   every DTD Biopython ships: what `elementDecl` makes of each, as a SHA-1 of the tables it builds
"""
import hashlib, io, json, os, random, sys
from urllib.error import URLError
import Bio
from Bio import Entrez
from Bio.Entrez import Parser
from Bio.Entrez.Parser import (DataHandler, DictionaryElement, ErrorElement, IntegerElement, ListElement, NoneElement,
                               OrderedListElement, StringElement)

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "entrez", "test", "golden", "entrez-parser.json")
NOT_AVAILABLE = "the parser cannot download while it parses; add the file with registerXsd first"

def offline(*args, **kwargs):
    raise URLError(NOT_AVAILABLE)
Parser.urlopen = offline
DataHandler.local_dtd_dir = None
DataHandler.local_xsd_dir = None

# Biopython opens a DTD by name and lets the file system decide whether it is there, so on a Mac, where names
# are matched without regard to case, "elink_101123.dtd" finds "eLink_101123.dtd", and on Linux it does not.
# The answers recorded here must not depend on the machine: a name matches only if it is spelled the same.
def exact(directory, original):
    names = set(os.listdir(directory))
    def open_file(self, filename):
        return original(self, filename) if filename in names else None
    open_file.__name__ = original.__name__
    return open_file
DataHandler.open_dtd_file = exact(DataHandler.global_dtd_dir, DataHandler.open_dtd_file)
DataHandler.open_xsd_file = exact(DataHandler.global_xsd_dir, DataHandler.open_xsd_file)

# Which of the module's own methods the cases reach. The checklist ticks a method only if a case exercised it,
# and for a class that is driven by callbacks the cases cannot say which callbacks ran: so each one is wrapped,
# here, to say so itself.
CALLED = set()
def traced(cls, name, function):
    import functools
    @functools.wraps(function)
    def wrapper(*args, **kwargs):
        CALLED.add(f"{cls.__name__}.{name}")
        return function(*args, **kwargs)
    return wrapper
for cls in (NoneElement, IntegerElement, StringElement, ListElement, DictionaryElement, OrderedListElement, ErrorElement,
            Parser.NotXMLError, Parser.CorruptedXMLError, Parser.ValidationError, DataHandler):
    for name, function in list(vars(cls).items()):
        if callable(function) and name != "__new__" and not isinstance(function, (staticmethod, classmethod, type)):
            setattr(cls, name, traced(cls, name, function))

MISSING = object()

def tags(s):
    """A frozenset of tags, which may hold None, in an order both languages can reproduce."""
    return None if s is None else sorted(s, key=lambda v: (v is not None, v or ""))

def enc(x):
    if x is None:
        return None
    out = {}
    if isinstance(x, NoneElement):
        out = {"t": "none", "tag": x.tag, "attrs": list(map(list, x.attributes.items()))}
    elif isinstance(x, IntegerElement):
        out = {"t": "int", "v": str(int(x)), "tag": x.tag, "attrs": list(map(list, x.attributes.items()))}
    elif isinstance(x, ErrorElement):
        out = {"t": "error", "v": str(x), "tag": x.tag}
    elif isinstance(x, StringElement):
        out = {"t": "str", "v": str(x), "tag": x.tag, "attrs": list(map(list, x.attributes.items()))}
    elif isinstance(x, OrderedListElement):
        out = {"t": "olist", "v": [[enc(i) for i in group] for group in x], "tag": x.tag, "attrs": list(map(list, x.attributes.items())),
               "allowed": tags(x.allowed_tags), "first": x.first_tag}
    elif isinstance(x, ListElement):
        out = {"t": "list", "v": [enc(i) for i in x], "tag": x.tag, "attrs": list(map(list, x.attributes.items())), "allowed": tags(x.allowed_tags)}
    elif isinstance(x, DictionaryElement):
        out = {"t": "dict", "v": [[k, enc(v)] for k, v in x.items()], "tag": x.tag, "attrs": list(map(list, x.attributes.items())),
               "allowed": tags(x.allowed_tags), "repeated": tags(x.repeated_tags)}
    elif isinstance(x, list):
        return {"t": "plain", "v": [enc(i) for i in x]}
    else:
        raise TypeError(type(x))
    key = getattr(x, "key", MISSING)
    if key is not MISSING:
        out["key"] = key
    return out

def settle(x):
    """Put a record's dictionaries in an order that does not change from run to run.

    A DictionaryElement starts with an empty list under each tag that may repeat, and it makes them by walking
    a frozenset — so their order is the order Python happens to hash the tag names in, which is different in
    every process. That order means nothing, and a golden file cannot hold it. Here the repeatable tags are put
    in alphabetical order, ahead of everything else, which stays in document order as Biopython has it; the port
    builds its dictionaries the same way.
    """
    if isinstance(x, DictionaryElement):
        items = list(x.items())
        repeated = x.repeated_tags or ()
        first = sorted((k, v) for k, v in items if k in repeated)
        rest = [(k, v) for k, v in items if k not in repeated]
        x.clear()
        for k, v in first + rest:
            dict.__setitem__(x, k, v)
            settle(v)
    elif isinstance(x, list):
        for i in x:
            settle(i)
    return x

def exc(e):
    return {"type": type(e).__name__, "msg": str(e)}

class TextStream:
    """A file opened in text mode, as far as the parser looks: `read` gives str."""
    def __init__(self, data): self.data = data.decode("latin-1")
    def read(self, n=-1): return "" if n == 0 else self.data

def run(fn, data, validate=True, escape=False, ignore_errors=False, text=False):
    source = TextStream(data) if text else io.BytesIO(data)
    out = {}
    if fn == "read":
        try:
            value = settle(Entrez.read(source, validate, escape, ignore_errors))
            out["value"] = enc(value)
            out["repr"] = repr(value)
        except Exception as e:
            out["exc"] = exc(e)
    else:
        records = []
        try:
            for record in Entrez.parse(source, validate, escape, ignore_errors):
                settle(record)
                records.append({"value": enc(record), "repr": repr(record)})
        except Exception as e:
            out["exc"] = exc(e)
        out["records"] = records
    return out

cases = []
def case(kind, fn, xml, **options):
    data = xml if isinstance(xml, bytes) else xml.encode("utf-8")
    result = run(fn, data, **options)
    if result.get("exc", {}).get("type") == "LookupError":
        # A mutation that renames the encoding is refused by Python's codec registry, not by Bio.Entrez.
        return
    cases.append({"kind": kind, "fn": fn, "xml": data.decode("latin-1"), "validate": options.get("validate", True),
                  "escape": options.get("escape", False), "ignore_errors": options.get("ignore_errors", False),
                  "text": options.get("text", False), **result})

def both(kind, xml, **options):
    case(kind, "read", xml, **options)
    case(kind, "parse", xml, **options)

X = '<?xml version="1.0" encoding="UTF-8"?>\n'
def doctype(root, name, public="-//NLM//DTD x//EN", base="https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20060628/"):
    return f'<!DOCTYPE {root} PUBLIC "{public}" "{base}{name}">\n'

ESEARCH = X + doctype("eSearchResult", "esearch.dtd") + (
    '<eSearchResult><Count>3</Count><RetMax>3</RetMax><RetStart>0</RetStart><QueryKey>1</QueryKey><WebEnv>MCID_x</WebEnv><IdList>\n'
    '<Id>19304878</Id>\n<Id>18606172</Id>\n<Id>16403221</Id>\n</IdList><TranslationSet><Translation><From>orchid</From><To>"orchidaceae"[MeSH Terms] OR orchid[All Fields]</To></Translation></TranslationSet>'
    '<TranslationStack><TermSet><Term>"orchidaceae"[MeSH Terms]</Term><Field>MeSH Terms</Field><Count>21</Count><Explode>Y</Explode></TermSet>'
    '<TermSet><Term>orchid[All Fields]</Term><Field>All Fields</Field><Count>1</Count><Explode>N</Explode></TermSet><OP>OR</OP><OP>GROUP</OP></TranslationStack>'
    '<QueryTranslation>"orchidaceae"[MeSH Terms] OR orchid[All Fields] &amp; &lt;more&gt;</QueryTranslation>'
    '<ErrorList><PhraseNotFound>abcd</PhraseNotFound><PhraseNotFound>efgh</PhraseNotFound><FieldNotFound>zz</FieldNotFound></ErrorList>'
    '<WarningList><PhraseIgnored>a</PhraseIgnored><QuotedPhraseNotFound>"x y"</QuotedPhraseNotFound><OutputMessage>No items found.</OutputMessage></WarningList></eSearchResult>\n')
ESEARCH_ERROR = X + doctype("eSearchResult", "esearch.dtd") + '<eSearchResult><ERROR>Empty term and query_key - nothing todo</ERROR></eSearchResult>\n'
ESUMMARY = X + doctype("eSummaryResult", "esummary-v1.dtd", base="https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20041029/") + (
    '<eSummaryResult>\n<DocSum>\n\t<Id>11472636</Id>\n\t<Item Name="PubDate" Type="Date">2001 Jun</Item>\n\t<Item Name="Source" Type="String">J Mol Biol</Item>\n'
    '\t<Item Name="AuthorList" Type="List">\n\t\t<Item Name="Author" Type="String">Reczko M</Item>\n\t\t<Item Name="Author" Type="String">Hatzigeorgiou A</Item>\n\t</Item>\n'
    '\t<Item Name="Title" Type="String">The <i>C. elegans</i> genome &amp; its &lt;friends&gt;</Item>\n\t<Item Name="PmcRefCount" Type="Integer">12</Item>\n'
    '\t<Item Name="Empty" Type="Integer"></Item>\n\t<Item Name="Big" Type="Integer">123456789012345678901234567890</Item>\n\t<Item Name="Neg" Type="Integer"> -7 </Item>\n'
    '\t<Item Name="ArticleIds" Type="List">\n\t\t<Item Name="pubmed" Type="String">11472636</Item>\n\t\t<Item Name="pubmed" Type="String">11472637</Item>\n\t\t<Item Name="doi" Type="String">10.1/x</Item>\n\t</Item>\n'
    '\t<Item Name="History" Type="List">\n\t\t<Item Name="medline" Type="Date">2001/07/27 10:01</Item>\n\t\t<Item Name="entrez" Type="Date">2001/07/27 10:00</Item>\n\t</Item>\n'
    '\t<Item Name="Stats" Type="Structure" extra="e">\n\t\t<Item Name="N" Type="Integer">2</Item>\n\t\t<Item Name="Inner" Type="Structure"><Item Name="U" Type="Unknown">u</Item><Item Name="E" Type="Enumerator">e</Item></Item>\n\t</Item>\n'
    '\t<Item Name="LangList" Type="List" note="n"><Item Name="Lang" Type="String" a="1">English</Item></Item>\n</DocSum>\n<DocSum><Id>2</Id></DocSum>\n</eSummaryResult>\n')
EINFO = X + doctype("eInfoResult", "einfo.dtd", base="https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20130322/") + (
    '<eInfoResult>\n<DbList>\n<DbName>pubmed</DbName>\n<DbName>protein</DbName>\n<DbName>nuccore</DbName>\n</DbList>\n</eInfoResult>\n')
EINFO_DB = X + doctype("eInfoResult", "einfo.dtd", base="https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20130322/") + (
    '<eInfoResult><DbInfo><DbName>pubmed</DbName><MenuName>PubMed</MenuName><Description>PubMed bibliographic record</Description><DbBuild>Build1</DbBuild>'
    '<Count>35000000</Count><LastUpdate>2026/11/27 09:00</LastUpdate><FieldList><Field><Name>ALL</Name><FullName>All Fields</FullName><Description>All terms</Description>'
    '<TermCount>1</TermCount><IsDate>N</IsDate><IsNumerical>N</IsNumerical><SingleToken>N</SingleToken><Hierarchy>N</Hierarchy><IsHidden>N</IsHidden></Field></FieldList>'
    '<LinkList><Link><Name>pubmed_books_refs</Name><Menu>Cited in Books</Menu><Description>d</Description><DbTo>books</DbTo></Link></LinkList></DbInfo></eInfoResult>')
ELINK = X + doctype("eLinkResult", "elink.dtd", base="https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20101123/") + (
    '<eLinkResult>\n<LinkSet><DbFrom>pubmed</DbFrom><IdList><Id>9298984</Id></IdList><LinkSetDb><DbTo>pubmed</DbTo><LinkName>pubmed_pubmed</LinkName>'
    '<Link><Id>9298984</Id><Score>2147483647</Score></Link><Link><Id>8794856</Id><Score>30049</Score></Link></LinkSetDb>'
    '<LinkSetDb><DbTo>pmc</DbTo><LinkName>pubmed_pmc</LinkName><Info>Empty result</Info></LinkSetDb></LinkSet>\n'
    '<LinkSet><DbFrom>pubmed</DbFrom><IdCheckList><Id HasLinkOut="Y" HasNeighbor="N">1</Id><IdLinkSet><Id>2</Id><LinkInfo><DbTo>a</DbTo><LinkName>b</LinkName><Priority>1</Priority></LinkInfo></IdLinkSet></IdCheckList></LinkSet>\n</eLinkResult>\n')
EPOST = X + doctype("ePostResult", "epost.dtd", base="https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20090526/") + (
    '<ePostResult>\n\t<InvalidIdList><Id>-1</Id></InvalidIdList>\n\t<QueryKey>1</QueryKey>\n\t<WebEnv>NCID_1_abc</WebEnv>\n</ePostResult>\n')
ESPELL = X + doctype("eSpellResult", "eSpell.dtd", base="https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20020122/") + (
    '<eSpellResult><Database>pubmed</Database><Query>biopythooon</Query><CorrectedQuery>biopython</CorrectedQuery>'
    '<SpelledQuery><Original></Original><Replaced>biopython</Replaced><Original> x</Original></SpelledQuery><ERROR/></eSpellResult>')
EGQUERY = X + doctype("Result", "egquery.dtd", base="https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20041029/") + (
    '<Result><Term>biopython</Term><eGQueryResult><ResultItem><DbName>pubmed</DbName><MenuName>PubMed</MenuName><Count>69</Count><Status>Ok</Status></ResultItem>'
    '<ResultItem><DbName>pmc</DbName><MenuName>PMC</MenuName><Count>1</Count><Status>Term or Database is not found</Status></ResultItem></eGQueryResult></Result>')
TAXON = X + doctype("TaxaSet", "taxon.dtd", public="-//NLM//DTD Taxon, 14th January 2002//EN", base="https://www.ncbi.nlm.nih.gov/entrez/query/DTD/") + (
    '<TaxaSet><Taxon>\n    <TaxId>9615</TaxId>\n    <ScientificName>Canis lupus familiaris</ScientificName>\n    <OtherNames>\n        <GenbankCommonName>dog</GenbankCommonName>\n'
    '        <Synonym>Canis familiaris</Synonym>\n        <Synonym>Canis domesticus</Synonym>\n    </OtherNames>\n    <ParentTaxId>9612</ParentTaxId>\n    <Rank>subspecies</Rank>\n'
    '    <LineageEx>\n        <Taxon><TaxId>131567</TaxId><ScientificName>cellular organisms</ScientificName><Rank>no rank</Rank></Taxon>\n    </LineageEx>\n</Taxon>\n'
    '<Taxon>\n    <TaxId>9685</TaxId>\n    <ScientificName>Felis catus</ScientificName>\n    <OtherNames><GenbankCommonName>domestic cat</GenbankCommonName></OtherNames>\n</Taxon>\n\n</TaxaSet>\n')

def article(pmid, title, abstract):
    return ('<PubmedArticle>\n    <MedlineCitation Status="MEDLINE" Owner="NLM">\n        <PMID Version="1">%s</PMID>\n        <DateCompleted><Year>2009</Year><Month>06</Month><Day>12</Day></DateCompleted>\n'
            '        <Article PubModel="Print-Electronic">\n            <Journal><ISSN IssnType="Electronic">1367-4811</ISSN><JournalIssue CitedMedium="Internet"><Volume>25</Volume><Issue>11</Issue>'
            '<PubDate><Year>2009</Year><Month>Jun</Month><Day>01</Day></PubDate></JournalIssue><Title>Bioinformatics (Oxford, England)</Title><ISOAbbreviation>Bioinformatics</ISOAbbreviation></Journal>\n'
            '            <ArticleTitle>%s</ArticleTitle>\n            <Pagination><MedlinePgn>1422-3</MedlinePgn></Pagination>\n            <Abstract>%s</Abstract>\n'
            '            <AuthorList CompleteYN="Y"><Author ValidYN="Y"><LastName>Cock</LastName><ForeName>Peter J A</ForeName><Initials>PJ</Initials></Author>'
            '<Author><CollectiveName>The Biopython Consortium</CollectiveName></Author></AuthorList>\n            <Language>eng</Language>\n'
            '            <PublicationTypeList><PublicationType UI="D016428">Journal Article</PublicationType></PublicationTypeList>\n        </Article>\n'
            '        <MedlineJournalInfo><Country>England</Country><MedlineTA>Bioinformatics</MedlineTA><NlmUniqueID>9808944</NlmUniqueID></MedlineJournalInfo>\n'
            '        <MeshHeadingList><MeshHeading><DescriptorName UI="D019295" MajorTopicYN="Y">Computational Biology</DescriptorName><QualifierName UI="Q000379">methods</QualifierName></MeshHeading></MeshHeadingList>\n'
            '    </MedlineCitation>\n    <PubmedData>\n        <History><PubMedPubDate PubStatus="pubmed"><Year>2009</Year><Month>3</Month><Day>24</Day></PubMedPubDate></History>\n'
            '        <PublicationStatus>ppublish</PublicationStatus>\n        <ArticleIdList><ArticleId IdType="pubmed">%s</ArticleId><ArticleId IdType="doi">10.1093/bioinformatics/btp163</ArticleId></ArticleIdList>\n'
            '    </PubmedData>\n</PubmedArticle>\n') % (pmid, title, abstract, pmid)
def pubmed(n, dtd="pubmed_250101.dtd", extra=""):
    body = "".join(article(19304878 + i, "Biopython: freely available <i>Python</i> tools &amp; more, part %d." % i,
                           '<AbstractText Label="SUMMARY" NlmCategory="UNASSIGNED">The Biopython Project is <sup>mature</sup> &lt;sic&gt;.</AbstractText><AbstractText>Second é paragraph %d.</AbstractText><CopyrightInformation>(c) x</CopyrightInformation>' % i)
                   for i in range(n))
    return X + doctype("PubmedArticleSet", dtd, public="-//NLM//DTD PubMedArticle, 1st January 2025//EN", base="https://dtd.nlm.nih.gov/ncbi/pubmed/out/") + "<PubmedArticleSet>\n" + body + extra + "</PubmedArticleSet>\n"
PUBMED = pubmed(2)
MATHML = X + doctype("PubmedArticleSet", "pubmed_250101.dtd", base="https://dtd.nlm.nih.gov/ncbi/pubmed/out/") + (
    '<PubmedArticleSet><PubmedArticle><MedlineCitation Status="Publisher" Owner="NLM"><PMID Version="1">1</PMID><Article PubModel="Print">'
    '<ArticleTitle>Mass of <mml:math xmlns:mml="http://www.w3.org/1998/Math/MathML" display="inline"><mml:mrow><mml:mi>m</mml:mi><mml:mo>=</mml:mo><mml:mn>2</mml:mn></mml:mrow></mml:math> things</ArticleTitle>'
    '<Abstract><AbstractText>A<sub>1</sub> <mml:math xmlns:mml="http://www.w3.org/1998/Math/MathML"><mml:mi>x</mml:mi></mml:math> and <DispFormula><mml:math xmlns:mml="http://www.w3.org/1998/Math/MathML"><mml:mi>y</mml:mi></mml:math></DispFormula></AbstractText></Abstract>'
    '</Article></MedlineCitation></PubmedArticle></PubmedArticleSet>')
IPG = X + ('<IPGReportSet xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="https://www.ncbi.nlm.nih.gov/data_specs/schema/IPGReportSet.xsd">\n'
           '<IPGReport product_acc="KJD53328.1" ipg="79092155">\n<Product accver="KJD53328.1" name="phenylalanine--tRNA ligase subunit alpha" org="Staphylococcus aureus" kingdom="Bacteria" slen="352" kingdom_taxid="2">trailing</Product>\n'
           '<ProteinList>\n<Protein accver="WP_000003566.1" source="RefSeq" name="p" taxid="1280" org="S. aureus" kingdom_taxid="2" kingdom="Bacteria" priority="0">\n'
           '<CDSList>\n<CDS accver="NZ_BHTZ01000005.1" start="5" stop="1063" strand="-" taxid="1280" org="S. aureus" kingdom_taxid="2" kingdom="Bacteria"/>\n'
           '<CDS accver="NZ_BHTQ01000005.1" start="9" stop="1067" strand="+" taxid="1280" org="S. aureus" kingdom_taxid="2" kingdom="Bacteria"/>\n</CDSList>\n</Protein>\n</ProteinList>\n'
           '<Statistics nuc_count="4" prot_count="2"/>\n</IPGReport>\n</IPGReportSet>\n')
PMC = X + ('<pmc-articleset><article xmlns:mml="http://www.w3.org/1998/Math/MathML" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:ali="http://www.niso.org/schemas/ali/1.0/" article-type="research-article" xml:lang="en" dtd-version="1.3">'
           '<processing-meta base-tagset="archiving" mathml-version="3.0" table-model="xhtml" tagset-family="jats"><restricted-by>pmc</restricted-by></processing-meta>'
           '<front><journal-meta><journal-id journal-id-type="nlm-ta">Sci Rep</journal-id><issn pub-type="epub">2045-2322</issn>'
           '<publisher><publisher-name>Nature</publisher-name><publisher-loc>London</publisher-loc><publisher-name>Springer</publisher-name><publisher-name specific-use="x">Third</publisher-name><publisher-loc>Berlin</publisher-loc></publisher></journal-meta>'
           '<article-meta><article-id pub-id-type="pmcid">PMC1</article-id><title-group><article-title>A <italic>title</italic> with &#x3B1;</article-title></title-group>'
           '<permissions><license><ali:license_ref specific-use="textmining">https://creativecommons.org/licenses/by/4.0/</ali:license_ref></license></permissions>'
           '<abstract><p>Text <ext-link ext-link-type="uri" xlink:href="https://example.org/">link</ext-link> and <inline-formula><mml:math id="M1"><mml:mi>x</mml:mi></mml:math></inline-formula>.</p></abstract>'
           '</article-meta></front><body><sec id="s1"><title>Intro</title><p>One.</p><p>Two <xref ref-type="bibr" rid="r1">1</xref>.</p></sec></body></article></pmc-articleset>')
JATS = X + '<!DOCTYPE article PUBLIC "-//NLM//DTD JATS (Z39.96) Journal Archiving and Interchange DTD with MathML3 v1.3 20210610//EN" "https://jats.nlm.nih.gov/archiving/1.3/JATS-archivearticle1-3-mathml3.dtd">\n' + (
    '<article article-type="research-article"><front><journal-meta><journal-id journal-id-type="nlm-ta">J</journal-id><issn pub-type="epub">1</issn></journal-meta>'
    '<article-meta><title-group><article-title>T &alpha; &mdash; <italic>i</italic></article-title></title-group>'
    '<abstract><p>P <inline-formula><mml:math><mml:mi>x</mml:mi></mml:math></inline-formula> <ext-link ext-link-type="uri" xlink:href="u">l</ext-link></p></abstract></article-meta></front>'
    '<body><sec><title>S</title><p>One&nbsp;two.</p><table-wrap><table><tbody><tr><td>c</td></tr></tbody></table></table-wrap></sec></body></article>')

PMC_IN_SET = X + '<!DOCTYPE pmc-articleset PUBLIC "-//NLM//DTD ARTICLE SET 2.0//EN" "https://dtd.nlm.nih.gov/ncbi/pmc/articleset/nlm-articleset-2.0.dtd">\n' + PMC[len(X):]

GOOD = {"pmc_in_set": PMC_IN_SET, "esearch": ESEARCH, "esummary": ESUMMARY, "einfo": EINFO, "einfo_db": EINFO_DB, "elink": ELINK, "epost": EPOST, "espell": ESPELL,
        "egquery": EGQUERY, "taxon": TAXON, "pubmed": PUBMED, "mathml": MATHML, "ipg": IPG, "pmc": PMC, "jats": JATS, "esearch_error": ESEARCH_ERROR}
for xml in GOOD.values():
    for options in ({}, {"validate": False}, {"escape": True}, {"ignore_errors": True}, {"validate": False, "escape": True, "ignore_errors": True}):
        both("docs", xml, **options)
both("docs", ESEARCH, text=True)
both("docs", b"", text=True)

def swap(xml, old, new):
    assert old in xml, old
    return xml.replace(old, new, 1)

ODD = [
    # --- not XML, or not enough of it -------------------------------------------------------------------------
    "", " ", "\n", "plain text, not XML", "<html><body>Error</body></html>", "LOCUS       AB000001\n", "{\"json\": true}", "<?xml", "<?xml version='1.0'?>",
    "<?xml version='1.0'?>\n", "<?xml version='1.0'?><!-- nothing -->", "<eSearchResult><Count>3</Count></eSearchResult>", X + "<eSearchResult><Count>3</Count></eSearchResult>",
    X + "<a/>", X + "junk", X + "<!DOCTYPE eSearchResult>", X + "<!DOCTYPE eSearchResult><eSearchResult/>", " " + ESEARCH, "﻿" + ESEARCH,
    ESEARCH.replace(X, ""), ESEARCH.replace(X, '<?xml version="1.0"?>'), ESEARCH.replace(X, '<?xml version="1.0" standalone="yes"?>'),
    ESEARCH.replace("UTF-8", "ISO-8859-1"), ESEARCH.replace("UTF-8", "us-ascii"), swap(ESEARCH, "</eSearchResult>", "</eSearchResult>trailing"),
    swap(ESEARCH, "</eSearchResult>", "</eSearchResult><more/>"), swap(ESEARCH, "</IdList>", "</Idlist>"), swap(ESEARCH, "<Count>3</Count>", "<Count>3"),
    swap(ESEARCH, "<Count>3</Count>", "<Count>&bogus;</Count>"), swap(ESEARCH, "<Count>3</Count>", "<Count>&#0;</Count>"), swap(ESEARCH, "<Count>3</Count>", "<Count>&#x41;&#66;</Count>"),
    swap(ESEARCH, "<Count>3</Count>", "<Count><![CDATA[<3>&]]></Count>"), swap(ESEARCH, "<Count>3</Count>", "<Count>3<!-- c --><?pi d?></Count>"),
    # --- DTDs: which one, from where, and what when it is not to be had ---------------------------------------
    swap(ESEARCH, "https://eutils", "http://eutils"), swap(ESEARCH, "https://eutils.ncbi.nlm.nih.gov", "https://example.org"), swap(ESEARCH, "https://eutils.ncbi.nlm.nih.gov", "https://nlm.nih.gov"),
    swap(ESEARCH, "https://eutils.ncbi.nlm.nih.gov", "https://evil.example/x.nlm.nih.gov"), swap(ESEARCH, "https://eutils.ncbi.nlm.nih.gov", "https://user@EUTILS.NCBI.NLM.NIH.GOV:443"),
    swap(ESEARCH, "https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20060628/", ""), swap(ESEARCH, "https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20060628/", "sub/dir/"),
    swap(ESEARCH, "https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20060628/", "https:"), swap(ESEARCH, "https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20060628/", "ftp://ftp.ncbi.nlm.nih.gov/"),
    swap(ESEARCH, "https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20060628/", "file:///etc/"), swap(ESEARCH, "https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20060628/", "HTTPS://eutils.ncbi.nlm.nih.gov/"),
    swap(ESEARCH, "https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20060628/", " https://eutils.ncbi.nlm.nih.gov/"), swap(ESEARCH, "esearch.dtd", "nosuch.dtd"), swap(ESEARCH, "esearch.dtd", "einfo.dtd"),
    swap(ESEARCH, "esearch.dtd", "ESEARCH.DTD"), swap(ELINK, "elink.dtd", "elink_101123.dtd"), swap(ELINK, "elink.dtd", "eLink_101123.dtd"),
    swap(ESEARCH, "esearch.dtd", "NCBI_Entity.mod.dtd"), swap(ESEARCH, "esearch.dtd", "Docsum_3_0.mod.dtd"), swap(ESEARCH, "esearch.dtd", "isolat1.ent"),
    swap(ESEARCH, 'PUBLIC "-//NLM//DTD x//EN" ', "SYSTEM "), swap(ESEARCH, '">\n<eSearchResult>', '" [<!ENTITY mine "MINE"><!ATTLIST Count unit CDATA "items">]>\n<eSearchResult><Term>&mine;</Term>'),
    swap(ESEARCH, '">\n<eSearchResult>', '" [<!ELEMENT Extra (#PCDATA)>]>\n<eSearchResult><Extra>x</Extra>'), swap(ESEARCH, '">\n<eSearchResult>', '" [<!ENTITY % local SYSTEM "einfo.dtd">%local;]>\n<eSearchResult><DbList><DbName>via</DbName></DbList>'),
    # --- tags the DTD does not have, and tags in the wrong place ------------------------------------------------
    swap(ESEARCH, "<Count>3</Count>", "<Count>3</Count><Unknown>u<Deeper a='1'>d</Deeper></Unknown>"), swap(ESEARCH, "<Count>3</Count>", "<DbName>pubmed</DbName>"),
    swap(ESEARCH, "<Id>18606172</Id>", "<Count>9</Count>"), swap(ESEARCH, "<Id>18606172</Id>", "<IdList><Id>1</Id></IdList>"), swap(ESEARCH, "<Count>3</Count>", "<Count>3</Count><Count>4</Count>"),
    swap(ESEARCH, "<Count>3</Count>", "<Count a='1' b='&lt;&quot;'>3<i>x</i><b c=\"d\">y<u/></b></Count>"), swap(ESEARCH, "<Count>3</Count>", "<Count/>"), swap(ESEARCH, "<eSearchResult>", "<eSearchResult a='1'>"),
    swap(ESEARCH, "<IdList>", "<IdList n='3'>"), swap(ESEARCH, "<Count>3</Count>", "text<Count>3</Count>more"), swap(ESEARCH, "<eSearchResult><Count>3</Count>", "<Count>3</Count><eSearchResult>"),
    X + doctype("Count", "esearch.dtd") + "<Count>3</Count>", X + doctype("IdList", "esearch.dtd") + "<IdList><Id>1</Id><Id>2</Id><Id>3</Id></IdList>", X + doctype("ERROR", "esearch.dtd") + "<ERROR>top</ERROR>",
    X + doctype("ERROR", "esearch.dtd") + "<ERROR></ERROR>", X + doctype("x", "esearch.dtd") + "<x/>", X + doctype("IdList", "esearch.dtd") + "<IdList/>",
    X + doctype("TranslationStack", "esearch.dtd") + "<TranslationStack><OP>AND</OP><TermSet><Term>t</Term></TermSet></TranslationStack>",
    # --- errors NCBI reports inside the XML -------------------------------------------------------------------------
    swap(ESEARCH, "<Count>3</Count>", "<ERROR>Something &amp; nothing</ERROR>"), swap(ESEARCH, "<Count>3</Count>", "<ERROR></ERROR>"), swap(ESEARCH, "<Count>3</Count>", "<ERROR/><Count>3</Count>"),
    swap(ESEARCH, "<Id>18606172</Id>", "<ERROR>in a list</ERROR>"), swap(ESEARCH, "<Count>3</Count>", "<ERROR>first</ERROR><ERROR>second</ERROR>"), swap(ESEARCH, "<Count>3</Count>", "<ERROR>with <b>markup</b></ERROR>"),
    swap(ELINK, "<DbTo>pmc</DbTo>", "<DbTo>pmc</DbTo><ERROR>link error</ERROR>"), swap(EINFO, "<DbList>", "<ERROR>no db</ERROR><DbList>"),
    # --- eSummary items ------------------------------------------------------------------------------------------------
    swap(ESUMMARY, 'Type="Integer">12<', 'Type="Integer">twelve<'), swap(ESUMMARY, 'Type="Integer">12<', 'Type="Integer">1_000<'), swap(ESUMMARY, 'Type="Integer">12<', 'Type="Integer">1<Item Name="x" Type="String">2</Item><'),
    swap(ESUMMARY, 'Name="PubDate" Type="Date"', 'Name="PubDate" Type="Nonsense"'), swap(ESUMMARY, 'Name="PubDate" Type="Date"', 'Type="Date"'), swap(ESUMMARY, 'Name="PubDate" Type="Date"', 'Name="PubDate"'),
    swap(ESUMMARY, 'Name="Source" Type="String">J Mol Biol', 'Name="Source" Type="String"><Item Name="n" Type="String">nested</Item> tail'), swap(ESUMMARY, '<Item Name="AuthorList" Type="List">', '<Item Name="AuthorList" Type="List" Name2="x">'),
    swap(ESUMMARY, "<Id>11472636</Id>", "<Id>11472636</Id><Stray/>"), swap(ESUMMARY, 'Name="ArticleIds" Type="List"', 'Name="ArticleIds" Type="Structure"'), swap(ESUMMARY, 'Name="History" Type="List"', 'Name="History" Type="String"'),
    X + doctype("Item", "esummary-v1.dtd", base="https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20041029/") + '<Item Name="n" Type="Integer">5</Item>',
    X + doctype("Item", "esummary-v1.dtd", base="https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20041029/") + '<Item Name="n" Type="Integer"/>',
    X + doctype("Item", "esummary-v1.dtd", base="https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20041029/") + '<Item Name="n" Type="String">s</Item>',
    X + doctype("Item", "esummary-v1.dtd", base="https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20041029/") + '<Item Name="n" Type="List"><Item Name="a" Type="String">1</Item><Item Name="b" Type="Integer">2</Item></Item>',
    X + doctype("Item", "esummary-v1.dtd", base="https://eutils.ncbi.nlm.nih.gov/eutils/dtd/20041029/") + '<Item Name="n" Type="Structure"><Item Name="a" Type="String">1</Item></Item>',
    # --- namespaces and schemas -----------------------------------------------------------------------------------------
    swap(IPG, "IPGReportSet.xsd", "NoSuch.xsd"), swap(IPG, "IPGReportSet.xsd", "NCBI_BlastOutput2.xsd"), swap(IPG, "https://www.ncbi.nlm.nih.gov", "http://www.ncbi.nlm.nih.gov"),
    swap(IPG, "https://www.ncbi.nlm.nih.gov", "https://example.org"), swap(IPG, ' xsi:noNamespaceSchemaLocation="https://www.ncbi.nlm.nih.gov/data_specs/schema/IPGReportSet.xsd"', ""),
    swap(IPG, 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ', 'xmlns:xsi="urn:other" '), swap(IPG, "<Statistics", "<Undeclared/><Statistics"), swap(IPG, "<IPGReport ", "<IPGReport xmlns:mml='http://www.w3.org/1998/Math/MathML' "),
    swap(ESEARCH, "<eSearchResult>", "<eSearchResult xmlns='urn:default'>"), swap(ESEARCH, "<eSearchResult>", "<eSearchResult xmlns:foo='urn:foo'>"), swap(ESEARCH, "<eSearchResult>", "<eSearchResult xmlns:mml='urn:wrong'>"),
    swap(ESEARCH, "<eSearchResult>", "<eSearchResult xmlns:xlink='http://www.w3.org/1999/xlink' xlink:href='h'>"), swap(ESEARCH, "<Count>3</Count>", "<Count xmlns:mml='http://www.w3.org/1998/Math/MathML'>3<mml:mi>x</mml:mi><mml:mrow><mml:mn>1</mml:mn></mml:mrow></Count>"),
    swap(ESEARCH, "<eSearchResult>", "<eSearchResult xmlns:ali='http://www.niso.org/schemas/ali/1.0/' xmlns:mml='http://www.w3.org/1998/Math/MathML'>"), swap(ESEARCH, "<Count>3</Count>", "<foo:Count>3</foo:Count>"),
    swap(MATHML, "<mml:mi>m</mml:mi>", "<mml:mi mathvariant='bold'>m</mml:mi><mml:nosuch/>"), swap(MATHML, 'xmlns:mml="http://www.w3.org/1998/Math/MathML" display="inline"', 'display="inline"'),
    swap(PMC, ' mathml-version="3.0"', ""), swap(PMC, 'tagset-family="jats"', 'tagset-family="bits"'), swap(PMC, ' base-tagset="archiving"', ""), swap(PMC, 'base-tagset="archiving"', 'base-tagset="publishing"'),
    swap(PMC_IN_SET, "<publisher><publisher-name>Nature</publisher-name>", "<publisher>"), swap(PMC_IN_SET, "<publisher-loc>London</publisher-loc>", "<issn>1</issn>"),
    swap(PMC_IN_SET, "<publisher>", "<publisher content-type='c'>"), swap(PMC_IN_SET, "<publisher-name>Nature</publisher-name>", "<publisher-name>Nat<sup>u</sup>re</publisher-name>"),
    swap(PMC, "<pmc-articleset>", "<pmc-articleset><stray/>"), swap(PMC, "</front>", "<nosuch/></front>"), swap(JATS, "&nbsp;", "&nosuchentity;"), swap(JATS, "<article article-type", "<article xmlns:xsi='http://www.w3.org/2001/XMLSchema-instance' article-type"),
    X + '<!DOCTYPE pmc-articleset PUBLIC "-//NLM//DTD ARTICLE SET 2.0//EN" "https://dtd.nlm.nih.gov/ncbi/pmc/articleset/nlm-articleset-2.0.dtd">\n<pmc-articleset><article><front><article-meta><title-group><article-title>t</article-title></title-group></article-meta></front></article></pmc-articleset>',
]
for xml in ODD:
    both("odd", xml)
    both("odd", xml, validate=False, ignore_errors=True)

# --- good documents broken one character at a time, or cut short ----------------------------------------------
ALPHABET = '<>/&;="\' x!?[]-\n'
rng = random.Random(20261128)
for name in ("esearch", "esummary", "elink", "taxon", "mathml", "ipg"):
    seed = GOOD[name]
    for _ in range(170):
        i = rng.randrange(len(seed) + 1)
        how = rng.randrange(4)
        if how == 0 and i < len(seed):
            text = seed[:i] + seed[i + 1:]
        elif how == 1:
            text = seed[:i] + rng.choice(ALPHABET) + seed[i:]
        elif how == 2:
            text = seed[:i] + rng.choice(ALPHABET) + seed[i + 1:]
        else:
            text = seed[:i]
        options = rng.choice(({}, {}, {"validate": False}, {"ignore_errors": True}, {"escape": True, "validate": False}))
        case("fuzz", rng.choice(("read", "parse")), text, **options)

# --- long documents, which `parse` reads 1,024 bytes at a time ------------------------------------------------
LONG = pubmed(9)
case("blocks", "parse", LONG)
case("blocks", "read", LONG)
case("blocks", "parse", pubmed(9, extra="<Bogus/>"))
case("blocks", "parse", pubmed(9, extra="<Bogus/>"), validate=False)
case("blocks", "parse", pubmed(9, extra="<PubmedArticle><MedlineCitation></PubmedArticle>"))
case("blocks", "parse", pubmed(20))
for cut in range(700, len(LONG), 911):
    case("blocks", "parse", LONG[:cut])
    case("blocks", "read", LONG[:cut])
for pad in (900, 990, 1000, 1020, 1030, 2100, 5000):
    case("blocks", "parse", swap(LONG, "<PubmedArticleSet>", "<!--" + "c" * pad + "-->\n<PubmedArticleSet>"))
    case("blocks", "parse", swap(LONG, "<!DOCTYPE", "<!--" + "c" * pad + "-->\n<!DOCTYPE"))
    case("blocks", "parse", swap(LONG, "<PMID Version=\"1\">19304880</PMID>", "<PMID Version=\"1\">19304880</PMID><!--" + "c" * pad + "-->"))
    case("blocks", "parse", swap(TAXON, "<TaxaSet>", "<TaxaSet>" + " " * pad))
    case("blocks", "parse", swap(TAXON, "\n\n</TaxaSet>", "<!--" + "c" * pad * 3 + "--></TaxaSet>"))
    case("blocks", "parse", swap(TAXON, "\n\n</TaxaSet>", " " * pad * 3))
case("blocks", "parse", swap(TAXON, "<Rank>subspecies</Rank>", "<Rank>subspecies</Rank><Nope/>") * 1)
case("blocks", "parse", swap(TAXON, "<TaxId>9685</TaxId>", "<TaxId>9685</TaxId>" + "<Synonym>s</Synonym>" * 400 + "<Nope/>"))

# --- every DTD Biopython ships: what elementDecl makes of it ----------------------------------------------------
def tables(handler):
    constructors = {}
    for name, (cls, args) in handler.constructors.items():
        if cls is ListElement:
            constructors[name] = ["list", tags(args[0])]
        elif cls is DictionaryElement:
            constructors[name] = ["dictionary", tags(args[0]), tags(args[1])]
        else:
            constructors[name] = ["orderedList", tags(args[0]), args[1]]
    return {"constructors": dict(sorted(constructors.items())), "strings": {k: tags(v) for k, v in sorted(handler.strings.items())},
            "items": sorted(handler.items), "errors": sorted(handler.errors)}

bundled = []
directory = DataHandler.global_dtd_dir
for name in sorted(os.listdir(directory)):
    xml = (X + f'<!DOCTYPE x SYSTEM "https://www.ncbi.nlm.nih.gov/dtd/{name}">\n<x/>').encode()
    handler = DataHandler(False, False, False)
    try:
        handler.read(io.BytesIO(xml))
        error = None
    except Exception as e:
        error = exc(e)
    text = json.dumps(tables(handler), separators=(",", ":"), ensure_ascii=False)
    bundled.append({"name": name, "exc": error, "elements": len(handler.constructors) + len(handler.strings), "sha1": hashlib.sha1(text.encode("utf-8")).hexdigest()})

# NoneElement compares equal to any other NoneElement and to nothing else; no document makes that comparison.
none = [NoneElement("Item", {}, "a"), NoneElement("Other", {"x": "y"}, "b")]
equality = [none[0] == none[1], none[0] == none[0], none[0] == None, none[0] == 0, none[0] == "", none[0] == []]  # noqa: E711

os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump({"biopython": Bio.__version__, "cases": cases, "bundled": bundled, "none_equality": equality, "called": sorted(CALLED)},
          open(OUT, "w"), ensure_ascii=True, separators=(",", ":"))
ok = sum(1 for c in cases if "exc" not in c)
print(len(cases), "cases,", ok, "without an exception;", len(bundled), "bundled DTDs ->", OUT)
if "-v" in sys.argv:
    for c in cases:
        if c["kind"] == "docs" and "exc" in c:
            print(c["fn"], c["xml"][60:140].replace("\n", " "), "->", c["exc"]["type"], c["exc"]["msg"][:120])
