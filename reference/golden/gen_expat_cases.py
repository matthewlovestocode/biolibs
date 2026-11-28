"""Golden cases for the expat stand-in -> packages/entrez/test/golden/expat.json

Bio.Entrez.Parser is written against pyexpat: it reads a document's DTD through an ElementDeclHandler and swaps
handlers while the document goes by. The port has no expat, so `packages/entrez/src/expat` stands in for it, and
this file measures the real one for that stand-in to be held to: which handlers are called with what, in what
order, for documents and DTDs of every shape — and, for the ones that are not well-formed, the error and the
line and column expat gives it.

Three kinds of case:
  doc      a document, the external entities it may ask for, and optionally a chunk size to feed it in
  bundled  every DTD Biopython ships, loaded as an external subset; the events are too many to keep, so a
           SHA-1 of them is kept instead
"""
import hashlib, io, json, os, random
from xml.parsers import expat
from Bio import Entrez

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "packages", "entrez", "test", "golden", "expat.json")
DTD_DIR = os.path.join(Entrez.__path__[0], "DTDs")

def run(xml, files=None, chunk=None, ext=True):
    """Parse `xml` (bytes) and return the handler calls as a list, the last being the error if there was one."""
    files = files or {}
    ev = []
    p = expat.ParserCreate(namespace_separator=" ")
    p.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_ALWAYS)
    def lst(m):
        return [m[0], m[1], m[2], [lst(c) for c in m[3]]]
    def external(context, base, systemId, publicId):
        ev.append(["EXT", systemId, publicId])
        data = files(systemId) if callable(files) else files.get(systemId)
        if data is None:
            return 1
        sub = p.ExternalEntityParserCreate(context)
        sub.ElementDeclHandler = lambda n, m: ev.append(["EL", n, lst(m)])
        sub.AttlistDeclHandler = lambda e, a, t, d, r: ev.append(["ATT", e, a, t, d, bool(r)])
        sub.EntityDeclHandler = lambda n, pe, v, b, s, pub, nn: ev.append(["ENT", n, bool(pe), v, s, pub, nn])
        sub.ParseFile(io.BytesIO(data if isinstance(data, bytes) else data.encode("utf-8")))
        return 1
    p.XmlDeclHandler = lambda v, e, s: ev.append(["X", v, e, s])
    p.StartElementHandler = lambda n, a: ev.append(["S", n, [[k, v] for k, v in a.items()]])
    p.EndElementHandler = lambda n: ev.append(["E", n])
    p.CharacterDataHandler = lambda d: ev.append(["C", d])
    p.StartNamespaceDeclHandler = lambda pre, uri: ev.append(["N+", pre, uri])
    p.EndNamespaceDeclHandler = lambda pre: ev.append(["N-", pre])
    p.AttlistDeclHandler = lambda e, a, t, d, r: ev.append(["ATT", e, a, t, d, bool(r)])
    p.EntityDeclHandler = lambda n, pe, v, b, s, pub, nn: ev.append(["ENT", n, bool(pe), v, s, pub, nn])
    if ext:
        p.ExternalEntityRefHandler = external
    try:
        if chunk:
            for i in range(0, len(xml), chunk):
                p.Parse(xml[i:i + chunk], False)
                ev.append(["FED", min(i + chunk, len(xml))])
            p.Parse(b"", True)
        else:
            p.Parse(xml, True)
    except expat.ExpatError as e:
        ev.append(["ERR", expat.ErrorString(e.code), e.lineno, e.offset])
    out = []
    for e in ev:  # expat splits character data where it likes; only the text matters
        if e[0] == "C" and out and out[-1][0] == "C":
            out[-1] = ["C", out[-1][1] + e[1]]
        else:
            out.append(e)
    return out

# Once a parser has been told the document is over it refuses every call, and after an error it repeats the error.
def afterwards(xml):
    p = expat.ParserCreate(namespace_separator=" ")
    out = []
    for data, final in ((xml, True), (b"", True), (b"", False), (b"x", False)):
        try:
            p.Parse(data, final)
            out.append(None)
        except expat.ExpatError as e:
            out.append([expat.ErrorString(e.code), e.lineno, e.offset])
    return out
AFTER = [b"<a/>", b"<a>\n<b/></a>\n", b"<?xml version='1.0'?>\n<r>text</r>", b"<a>\r\n</a>\r\n\r\n", b"<a/>\n\n  "]
after = [{"xml": xml.decode("latin-1"), "calls": afterwards(xml)} for xml in AFTER]

cases = []
skipped = []
def doc(xml, files=None, chunk=None, ext=True, kind="doc"):
    data = xml if isinstance(xml, bytes) else xml.encode("utf-8")
    try:
        events = run(data, files, chunk, ext)
    except LookupError:
        # A mutation that renames the encoding is refused by Python's codec registry, not by expat: nothing to port.
        skipped.append(xml)
        return
    if chunk:
        # Fed in pieces, expat hands character data over in pieces too, and nothing reads it that way: what
        # matters is which piece each tag and each declaration is reported in.
        events = [e for e in events if e[0] != "C"]
    cases.append({"kind": kind, "xml": data.decode("latin-1"), "files": files or {}, "chunk": chunk, "ext": ext, "events": events})

H = '<?xml version="1.0"?>\n'
D = '<!DOCTYPE r SYSTEM "r.dtd">\n'
def dtd(text, body="<r/>", extra=None, kind="dtd"):
    files = {"r.dtd": text}
    files.update(extra or {})
    doc(H + D + body, files, kind=kind)

# --- entities in content and in attribute values -----------------------------------------------------------
doc(H + D + "<r>a&foo;b</r>")
dtd("<!ELEMENT r (#PCDATA)>", "<r>a&foo;b</r>")
doc(H + D + "<r>a&foo;b</r>", ext=False)
doc(H + "<r>a&foo;b</r>")
doc(H + '<!DOCTYPE r [<!ENTITY bar "B">]>\n<r>a&foo;b&bar;</r>')
doc(H + '<!DOCTYPE r [<!ENTITY bar "B">]>\n<r>a&bar;b</r>')
doc("<!DOCTYPE r [<!ENTITY bar 'B'>]><r>a&bar;b</r>")
doc(H + '<!DOCTYPE r [<!ENTITY % p "x">%p;]>\n<r>a&foo;b</r>')
doc(H.replace("?>", " standalone='yes'?>") + D + "<r>a&foo;b</r>", {"r.dtd": "<!ELEMENT r (#PCDATA)>"})
doc(H.replace("?>", " standalone='no'?>") + D + "<r>a&foo;b</r>", {"r.dtd": "<!ELEMENT r (#PCDATA)>"})
doc(H.replace("?>", " encoding='UTF-8'?>") + D + "<r>é&e;</r>", {"r.dtd": "<!ENTITY e 'è&#233;'>"})
dtd("<!ELEMENT r (#PCDATA)>", "<r x='a&foo;b'/>")
dtd('<!ENTITY foo "<i>x&#38;amp;y</i>z"><!ENTITY lt2 "&#38;#60;"><!ENTITY amp2 "&#38;#38;"><!ENTITY foo "second">', "<r>a&foo;b&lt2;&amp2;</r>")
dtd('<!ENTITY foo "<i>x&#38;y</i>z">', "<r>a&foo;b</r>")
dtd('<!ENTITY foo "<i>x">', "<r>a&foo;b</r>")
dtd('<!ENTITY foo "x</r>">', "<r>a&foo;b</r>")
dtd('<!ENTITY foo "<i a=\'1\'>x<!-- c --><![CDATA[<&]]></i><j/>t">', "<r>a&foo;b&foo;</r>")
dtd('<!ENTITY a "&b;"><!ENTITY b "&a;">', "<r>&a;</r>")
dtd('<!ENTITY a "1&b;2"><!ENTITY b "[&c;]"><!ENTITY c "deep">', "<r>&a;&a;</r>")
dtd('<!ENTITY a " p  &b; q "><!ENTITY b "<">', "<r x='&a;' y='1 &#10; 2'/>")
dtd('<!ENTITY a "&b;"><!ENTITY b "&a;">', "<r x='&a;'/>")
dtd('<!ENTITY a "line1\nline2\ttab">', "<r x='&a;'>&a;</r>")
dtd('<!ENTITY e SYSTEM "e.txt"><!ENTITY u SYSTEM "u.gif" NDATA gif>', "<r>a&e;b</r>")
dtd('<!ENTITY alpha "&#x3B1;"><!ENTITY nbsp "&#160;"><!ENTITY big "&#x1F600;">', "<r>&alpha;&nbsp;&big;</r>")
# --- attribute defaults, types and namespaces ----------------------------------------------------------------
dtd('<!ENTITY a " p  &b; q "><!ENTITY b "B"><!ATTLIST r z NMTOKENS #IMPLIED id ID #IMPLIED q CDATA "dq" e (a|b) "b" c CDATA #IMPLIED f CDATA #FIXED "ff" x CDATA #IMPLIED><!ATTLIST r q CDATA "second" g CDATA "gg">',
    "<r x='&a;' y='1 &#10; 2' z='  a   b  ' id='  i  d ' c=' k '/>")
dtd('<!ATTLIST r a NMTOKEN #IMPLIED b NMTOKEN "  d  f  " c CDATA "  d  f  " d ENTITIES "x &#32; y" e CDATA "x&#32;&#32;y&#10;z\tw\nv">',
    "<r a=' &#32; x &#32;&#32; y&#9;z '/>")
dtd('<!ATTLIST r a CDATA "one"><!ATTLIST r a CDATA "two" b CDATA #IMPLIED><!ATTLIST r b CDATA "late" a ID #IMPLIED>', "<r/>")
dtd('<!ATTLIST r a ID #IMPLIED><!ATTLIST r a CDATA "x">', "<r a=' v '/>")
dtd('<!ATTLIST r xmlns:mml CDATA #FIXED "http://www.w3.org/1998/Math/MathML" xmlns:xlink CDATA #FIXED "http://www.w3.org/1999/xlink"><!ATTLIST s xlink:type CDATA "simple" xmlns:mml CDATA #FIXED "http://www.w3.org/1998/Math/MathML"><!ATTLIST mml:m xmlns:mml CDATA #FIXED "http://www.w3.org/1998/Math/MathML" k CDATA "v">',
    "<r e='a'><s/><mml:m/><s xmlns:mml='other'><mml:m/></s></r>")
dtd('<!ATTLIST r xmlns CDATA #FIXED "u:default" p:a CDATA "v">', "<r><s/></r>")
dtd('<!ATTLIST r xml:lang CDATA "en" t NOTATION (a|b) "a" u (x) #REQUIRED>', "<r/>")
doc(H + "<r xmlns='u:d' xmlns:a='u:a' xmlns:b='u:b' a:x='1' y='2'><a:c b:z='3'/><c xmlns=''/></r>")
doc(H + "<r xml:lang='en'><a:b xmlns:a='u'/></r>")
doc(H + "<r><a:b/></r>")
for binding in ("xmlns:a='u v'", "xmlns='u v'", "xmlns:ok='u' xmlns:a='u v'", "xmlns:a=''", "xmlns:xml='u'", "xmlns:xml='http://www.w3.org/XML/1998/namespace'",
                "xmlns:a='http://www.w3.org/XML/1998/namespace'", "xmlns:xmlns='u'", "xmlns:a='http://www.w3.org/2000/xmlns/'", "xmlns='http://www.w3.org/2000/xmlns/'",
                "xmlns:ok='u' xmlns:xmlns='u' a:b='c'", "xmlns:a='u\tv'", "xmlns:xmlx='u'"):
    doc(H + "<r>text<s " + binding + "/></r>")
    doc(H + "<r>text<s " + binding + "></s></r>")
doc(H + "<r xmlns:a='u' xmlns:b='v'><s xmlns:c='w' x:y='1'/></r>")
doc(H + "<r xmlns:a='u' xmlns:b='v'><s xmlns:c='w' xmlns:d='z' x:y='1'></s></r>")
for content in ("<!x>", "<!-x>", "<!", "<!-", "<![x", "<![CDAT", "<![CDATx[", "<![CDATA", "<?x=1?>", "<?x?y?>", "<?x ?y?>", "<?XML v?>", "<?xmlx v?>"):
    doc(H + "<r>text" + content + "</r>")
    doc(H + content + "<r/>")
for decl in ('<?xml version"1.0"?>', '<?xml version="1!.0"?>', '<?xml version="1.0" encoding="U TF"?>', '<?xml version="1.0" encoding="UTF-8" standalone="yes" x="1"?>',
             '<?xml version="1.0" standalone="yes" encoding="UTF-8"?>', '<?xml version="1.0"encoding="UTF-8"?>', '<?xml version="1.0" encoding="UTF-8?>', '<?xml version = "1.0" ?>',
             '<?xml version="1.0" encoding="8"?>', '<?xml version="1.0" standalone="maybe"?>', '<?xml version="1.0" standalone="yes"junk?>', '<?xml =?>', '<?xml v\u00e9rsion="1.0"?>',
             '<?xmlversion="1.0"?>', '<?xml version="1.0\'?>'):
    doc(decl + "\n<r/>")
# --- the internal subset --------------------------------------------------------------------------------------
doc(H + '<!DOCTYPE r SYSTEM "r.dtd" [<!ENTITY foo "internal"><!ATTLIST r q CDATA "iq"><!ELEMENT r (a,b)><!ENTITY % pe "<!ENTITY viape \'P\'>">%pe;]>\n<r>&foo;&viape;</r>',
    {"r.dtd": '<!ENTITY foo "external"><!ATTLIST r q CDATA "eq" w CDATA "ew"><!ELEMENT r (#PCDATA)>'})
doc(H + '<!DOCTYPE r PUBLIC "-//A//B  C//EN"\n "r.dtd" [ <!-- it\'s > a comment --> <?pi >?> ]>\n<r/>', {"r.dtd": "<!ELEMENT r EMPTY>"})
doc(H + '<!DOCTYPE r [<!ENTITY % e SYSTEM "e.mod">%e;<!ELEMENT r (%cm;)>]><r/>', {"e.mod": '<!ENTITY % cm "a|b"><!ELEMENT a EMPTY>'})
doc(H + '<!DOCTYPE r [<!ENTITY % cm "a|b"><!ELEMENT r (%cm;)>]><r/>')
doc(H + '<!DOCTYPE r [<!ENTITY % cm "a|b"><!ENTITY v "x%cm;y">]><r/>')
doc(H + '<!DOCTYPE r [<![INCLUDE[<!ELEMENT r EMPTY>]]>]><r/>')
doc(H + '<!DOCTYPE r [%undef;<!ENTITY a "A">]><r>&a;&b;</r>')
doc(H.replace("?>", " standalone='yes'?>") + '<!DOCTYPE r [%undef;<!ENTITY a "A">]><r>&a;</r>')
doc(H + '<!DOCTYPE r [<!ATTLIST r a CDATA "&u;">]><r/>')
doc(H + '<!DOCTYPE r SYSTEM "r.dtd" [<!ATTLIST r a CDATA "&u;">]><r/>')
for bad in ['<!DOCTYPE>', '<!DOCTYPE r SYSTEM>', '<!DOCTYPE r PUBLIC "a">', '<!DOCTYPE r PUBLIC "a{b" "c">', '<!DOCTYPE r x>', '<!DOCTYPE r SYSTEM "a" "b">',
            '<!DOCTYPE r [<!ELEMENT r>]>', '<!DOCTYPE r [<!FOO r>]>', '<!DOCTYPE r [ x ]>', '<!DOCTYPE r []', '<!DOCTYPE r [', '<!DOCTYPE r SYSTEM "r.dtd"',
            '<!DOCTYPE r [<!ENTITY a "x">', '<!DOCTYPE r [<!ENTITY a "x"> ] x>', '<!DOCTYPE r [<!-- unclosed ]>', '<!DOCTYPE r SYSTEM \'r.dtd\' []>',
            '<!DOCTYPE r [<!ENTITY a "&#0;">]>', '<!DOCTYPE r [<!ENTITY a "% ">]>', '<!DOCTYPE r [<!ENTITY a "&x">]>', '<!DOCTYPE r:s:t>', '<!DOCTYPE a:r>']:
    doc(H + bad + "<r/>", {"r.dtd": "<!ELEMENT r EMPTY>"})
# --- external parameter entities, conditional sections, and when declarations stop counting -------------------
dtd('<!ENTITY % m SYSTEM "m.mod"><!ENTITY % m2 PUBLIC "-//X//Y" "sub/m2.mod">%m;%m2;<!ELEMENT r (%cm;)>', extra={"m.mod": '<!ENTITY % cm "a|b"><!ELEMENT a EMPTY>', "sub/m2.mod": "<!ELEMENT b ANY>"})
dtd('<!ENTITY % m SYSTEM "missing.mod">%m;<!ENTITY after "A"><!ATTLIST r a CDATA "d"><!ELEMENT r ANY>', "<r>&after;</r>")
dtd('<!ENTITY % m SYSTEM "m.mod"><!ELEMENT r (%m;)>', extra={"m.mod": "<!ELEMENT viam EMPTY>"})
dtd('<!ENTITY % m SYSTEM "m.mod"><!ENTITY v "a%m;b">', "<r>&v;</r>", extra={"m.mod": "<!ELEMENT viam EMPTY>"})
dtd('<?xml version="1.0" encoding="UTF-8"?>\n<!ELEMENT r EMPTY>')
dtd('<?xml encoding="UTF-8"?><!ELEMENT r EMPTY>')
dtd('<?xml version="1.0"?><!ELEMENT r EMPTY>')
dtd(' <?xml version="1.0" encoding="UTF-8"?><!ELEMENT r EMPTY>')
dtd('<!ELEMENT r EMPTY><?xml version="1.0" encoding="UTF-8"?>')
dtd('<!ELEMENT a (b)><!ELEMENT c (b)*><!ELEMENT d (b*)><!ELEMENT e ((b))><!ELEMENT f (b,c)+><!ELEMENT g (b|c)*><!ELEMENT h (#PCDATA)><!ELEMENT i (#PCDATA)*><!ELEMENT j (#PCDATA|b|c)*><!ELEMENT k EMPTY><!ELEMENT l ANY><!ELEMENT m ((b|c)?,(d,e*)+,f?)><!ELEMENT a (c)><!ELEMENT n:o (p:q?,r+)?>')
dtd('<!ENTITY % x "INCLUDE"><!ENTITY % y "IGNORE"><![%x;[<!ELEMENT a EMPTY><![%y;[<!ELEMENT b EMPTY>]]>]]><![ IGNORE [<!ELEMENT c EMPTY><![INCLUDE[<!ELEMENT d EMPTY>]]> ]]><!ENTITY % x "IGNORE"><![%x;[<!ELEMENT e EMPTY>]]><!ENTITY % att "q CDATA #IMPLIED"><!ENTITY % nm "f"><!ELEMENT %nm; (%nm;,g)><!ATTLIST %nm; %att;>')
dtd('<!ENTITY % nm "f"><!ELEMENT %nm; (%nm;g)>')
dtd('<!ENTITY % d "<!ELEMENT a EMPTY>"><![INCLUDE[%d;]]>')
dtd('<!ENTITY % d "<!ELEMENT a EMPTY>">%d;<![INCLUDE[ <!ELEMENT b EMPTY> ]]>')
dtd('<!ENTITY % d "<!ELEMENT a ">%d; EMPTY>')
dtd('<!ENTITY % d "<!ELEMENT a EMPTY><!ELEMENT b ">%d;')
dtd('<!ENTITY % d "(a|b)"><!ELEMENT r %d;><!ENTITY % o "(a"><!ENTITY % c "b)"><!ELEMENT s %o;,%c;>')
dtd('<!ENTITY % a "%b;"><!ENTITY % b "%a;">%a;')
dtd('<!ENTITY % a "x"><!ENTITY % b "%a;%a;"><!ENTITY v "[%b;]"><!ENTITY % q "&#37;a;"><!ENTITY w "%q;">', "<r>&v;&w;</r>")
dtd('<!ENTITY v "a%undef;b"><!ENTITY after "A">', "<r>&v;&after;</r>")
dtd('<!ELEMENT a (%undef;)>')
dtd('%undef;<!ELEMENT a EMPTY><!ENTITY after "A"><!ATTLIST r a CDATA "d">', "<r>&after;</r>")
dtd('<![INCLUDE[<!ELEMENT a EMPTY>')
dtd('<![IGNORE[<!ELEMENT a EMPTY>')
dtd('<![IGNORE[ ]]]><!ELEMENT a EMPTY>')
dtd('<!ELEMENT a EMPTY>]]>')
dtd('<!ELEMENT a EMPTY>]')
dtd('<!ELEMENT a EMPTY><r/>')
dtd('<!NOTATION n SYSTEM "v"><!NOTATION m PUBLIC "p"><!NOTATION o PUBLIC "p" "s"><!ENTITY u SYSTEM "x" NDATA n><!ENTITY % pp PUBLIC "p  q" "s"><!ENTITY lt "no"><!ENTITY amp "&#38;#38;">', "<r>&lt;&amp;</r>")
dtd("<!ENTITY a 'x\r\ny\rz'><!ATTLIST r a CDATA 'x\r\ny\rz\r'>", "<r>&a;</r>")
dtd("<!ELEMENT r (a,\r\n b)>\r\n<!ELEMENT a (b,|c)>")
dtd("<!ELEMENT r (a,\r b)>\r<!ELEMENT a (b|c,d)>")
dtd("\n\n<!ELEMENT a (b,c|d)>")
# --- when an incremental parser reports what ----------------------------------------------------------------
LONG = H + "<!-- " + "x" * 40 + " -->\n" + D + "<r a='1'>text<s>more</s> tail<t/></r>\n"
for chunk in (1, 7, 16, 1024):
    doc(LONG, {"r.dtd": "<!ELEMENT r ANY><!ATTLIST r b CDATA 'dflt'>"}, chunk=chunk)
# Since 2.6 expat will not look again at a token it could not finish until there is twice as much of it, so a
# long comment, tag or CDATA section holds back everything behind it. Bio.Entrez.parse feeds 1024 bytes at a time.
for n in range(100, 9000, 397):
    doc(H + "<r><a/><!--" + "x" * n + "--><b/><c k='" + "y" * (n // 2) + "'/><d/><![CDATA[" + "z" * (n * 2) + "]]><e/>" + "t" * n + "<f/></r>", chunk=1024, kind="deferral")
for n in (1, 2, 3, 5, 64, 500):
    doc(H + "<r><a/><!--" + "x" * 3000 + "--><b/>" + "<c/>" * 700 + "</r>", chunk=n, kind="deferral")
# A problem is reported where it is, but noticed only when the token it is in has been read to its end: a
# mismatched end tag is blamed at its name and found at its ">". Which call fails depends on the second.
for bad in ("<r><aaaaaaaa>text</bbbbbbbb></r>", "<r><a x='1' y='2' x='3' zzzzzzzzzzzz='4'/></r>", "<r><p:a qqqqqqqqqqqqqqqq='1'/></r>", "<r>text &undefinedentity; more</r>",
            "<r><a xmlns:p='u v' bbbbbbbbbbbbbbbb='1'/></r>"):
    for chunk in (3, 8, 13):
        doc(H + bad, chunk=chunk, kind="deferral")
doc("<r>a</r>")
doc(H + "<r>a</r>", chunk=5)
doc(H + D + "<r><s></r>", {"r.dtd": "<!ELEMENT r ANY>"}, chunk=8)

# --- every way a DTD can be broken, by breaking good ones one character at a time -----------------------------
SEEDS = [
    ('<!-- c --><?pi x?><!ELEMENT a (b,c?,(d|e)*)+><!ELEMENT b (#PCDATA|x:y)*><!ELEMENT c EMPTY><!ELEMENT d ANY>\n'
     '<!ATTLIST a id ID #REQUIRED t (x|y|z) "x" n NMTOKENS #IMPLIED f CDATA #FIXED "v &amp; w" xmlns:q CDATA #FIXED "u:q">\n'
     '<!ENTITY ge "text &#65; &ge2; done"><!ENTITY ge2 \'two\'><!ENTITY % pe "<!ELEMENT e (a)>"> %pe;\n'
     '<!ENTITY ext SYSTEM "e.txt"><!ENTITY pub PUBLIC "-//A//B" "p.txt" NDATA n><!NOTATION n SYSTEM "viewer">\n'
     '<![INCLUDE[<!ELEMENT f (a|b)>]]><![IGNORE[<!ELEMENT g (a,,b)>]]>\n'
     '<!ENTITY % cm "a|b"><!ELEMENT h (%cm;)><!ENTITY % m SYSTEM "m.mod">%m;'),
    ('<?xml version="1.0" encoding="UTF-8"?>\n<!ENTITY % a.b "x | y">\n<!ENTITY % inc "INCLUDE">\n<![%inc;[\n<!ELEMENT r ((%a.b;)+, z?)>\n]]>\n'
     '<!ATTLIST r\n  one CDATA #IMPLIED\n  two (p|q) "p">\n<!ENTITY % att "three NMTOKEN #REQUIRED">\n<!ATTLIST x %att;>\n'),
]
ALPHABET = '<>!%&;()|,*+?#[]"\' -x\n'
rng = random.Random(20261128)
for seed in SEEDS:
    for _ in range(700):
        i = rng.randrange(len(seed) + 1)
        how = rng.randrange(3)
        if how == 0 and i < len(seed):
            text = seed[:i] + seed[i + 1:]
        elif how == 1:
            text = seed[:i] + rng.choice(ALPHABET) + seed[i:]
        else:
            text = seed[:i] + rng.choice(ALPHABET) + seed[i + 1:]
        dtd(text, "<r>&ge;</r>", extra={"m.mod": "<!ELEMENT viam EMPTY>"}, kind="fuzz")
INTERNAL = H + '<!DOCTYPE r PUBLIC "-//A//B" "r.dtd" [\n<!ELEMENT r (a|b)*>\n<!ENTITY % p "<!ENTITY ge \'G\'>">\n%p;\n<!ATTLIST r a CDATA "d" b (x|y) #IMPLIED>\n<!ENTITY e2 "2&ge;">\n]>\n<r b="x">&e2;</r>'
for _ in range(500):
    i = rng.randrange(len(H), INTERNAL.index("<r b"))
    how = rng.randrange(3)
    if how == 0:
        text = INTERNAL[:i] + INTERNAL[i + 1:]
    elif how == 1:
        text = INTERNAL[:i] + rng.choice(ALPHABET) + INTERNAL[i:]
    else:
        text = INTERNAL[:i] + rng.choice(ALPHABET) + INTERNAL[i + 1:]
    doc(text, {"r.dtd": "<!ELEMENT viaext EMPTY>"}, kind="fuzz")

# --- every DTD Biopython ships -------------------------------------------------------------------------------
SHIPPED = set(os.listdir(DTD_DIR))
def shipped(system_id):
    # By exact name: a Mac's file system would find a DTD under the wrong capitals, and Linux's would not.
    name = os.path.basename(system_id)
    return open(os.path.join(DTD_DIR, name), "rb").read() if name in SHIPPED else None

bundled = []
for name in sorted(os.listdir(DTD_DIR)):
    xml = (H + f'<!DOCTYPE x SYSTEM "{name}">\n<x/>').encode()
    events = run(xml, shipped)
    text = json.dumps(events, separators=(",", ":"), ensure_ascii=False)
    bundled.append({"name": name, "count": len(events), "sha1": hashlib.sha1(text.encode("utf-8")).hexdigest(),
                    "error": events[-1] if events[-1][0] == "ERR" else None})

os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump({"expat": list(expat.version_info), "cases": cases, "bundled": bundled, "after": after}, open(OUT, "w"), ensure_ascii=True, separators=(",", ":"))
print(len(cases), "cases,", len(skipped), "skipped for an unknown encoding,", len(bundled), "bundled DTDs ->", OUT)
