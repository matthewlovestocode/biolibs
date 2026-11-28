## Bio.Entrez.Parser


### Bio.Entrez.Parser.NoneElement

- [x] `__init__(self, tag, attributes, key)`
- [x] `__repr__(self)`
- [x] `__eq__(self, other)`

### Bio.Entrez.Parser.IntegerElement

- [x] `__new__(cls, value, *args, **kwargs)`
- [x] `__init__(self, value, tag, attributes, key)`
- [x] `__repr__(self)`

### Bio.Entrez.Parser.StringElement

- [x] `__new__(cls, value, *args, **kwargs)`
- [x] `__init__(self, value, tag, attributes, key)`
- [x] `__repr__(self)`

### Bio.Entrez.Parser.ListElement

- [x] `__init__(self, tag, attributes, allowed_tags, key=None)`
- [x] `__repr__(self)`
- [x] `store(self, value)`

### Bio.Entrez.Parser.DictionaryElement

- [x] `__init__(self, tag, attrs, allowed_tags, repeated_tags=None, key=None)`
- [x] `__repr__(self)`
- [x] `store(self, value)`

### Bio.Entrez.Parser.OrderedListElement

- [x] `__init__(self, tag, attributes, allowed_tags, first_tag, key=None)`
- [x] `__repr__(self)`
- [x] `store(self, value)`

### Bio.Entrez.Parser.ErrorElement

- [x] `__new__(cls, value, *args, **kwargs)`
- [x] `__init__(self, value, tag)`
- [x] `__repr__(self)`

### Bio.Entrez.Parser.NotXMLError

- [x] `__init__(self, message)`
- [x] `__str__(self)`

### Bio.Entrez.Parser.CorruptedXMLError

- [x] `__init__(self, message)`
- [x] `__str__(self)`

### Bio.Entrez.Parser.ValidationError

- [x] `__init__(self, name)`
- [x] `__str__(self)`

### Bio.Entrez.Parser.DataHandler

- [x] `__init__(self, validate, escape, ignore_errors)`
- [x] `read(self, source)`
- [x] `parse(self, source)`
- [x] `xmlDeclHandler(self, version, encoding, standalone)`
- [x] `handleMissingDocumentDefinition(self, tag, attrs)`
- [x] `startNamespaceDeclHandler(self, prefix, uri)`
- [x] `endNamespaceDeclHandler(self, prefix)`
- [x] `schemaHandler(self, name, attrs)`
- [x] `startElementHandler(self, tag, attrs)`
- [x] `startRawElementHandler(self, name, attrs)`
- [x] `startSkipElementHandler(self, name, attrs)`
- [x] `endStringElementHandler(self, tag)`
- [x] `endRawElementHandler(self, name)`
- [x] `endSkipElementHandler(self, name)`
- [x] `endErrorElementHandler(self, tag)`
- [x] `endElementHandler(self, name)`
- [x] `endIntegerElementHandler(self, tag)`
- [x] `characterDataHandlerRaw(self, content)`
- [x] `characterDataHandlerEscape(self, content)`
- [x] `skipCharacterDataHandler(self, content)`
- [x] `parse_xsd(self, root)`
- [x] `elementDecl(self, name, model)`
- [x] `open_dtd_file(self, filename)`
- [x] `open_xsd_file(self, filename)`
- [-] `save_dtd_file(self, filename, text)`
- [-] `save_xsd_file(self, filename, text)`
- [x] `verify_security(self, url, verify_hostname=True)`
- [x] `externalEntityRefHandler(self, context, base, systemId, publicId)`
