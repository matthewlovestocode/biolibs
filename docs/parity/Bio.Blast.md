## Bio.Blast

- [x] `parse(source)`
- [x] `qblast(program, database, sequence, url_base='https://blast.ncbi.nlm.nih.gov/Blast.cgi', auto_format=None, composition_based_statistics=None, db_genetic_code=None, endpoints=None, entrez_query='(none)', expect=10.0, filter=None, gapcosts=None, genetic_code=None, hitlist_size=50, i_thresh=None, layout=None, lcase_mask=None, matrix_name=None, nucl_penalty=None, nucl_reward=None, other_advanced=None, perc_ident=None, phi_pattern=None, query_file=None, query_believe_defline=None, query_from=None, query_to=None, searchsp_eff=None, service=None, threshold=None, ungapped_alignment=None, word_size=None, short_query=None, alignments=500, alignment_view=None, descriptions=500, entrez_links_new_window=None, expect_low=None, expect_high=None, format_entrez_query=None, format_object=None, format_type='XML', ncbi_gi=None, results_file=None, show_overview=None, megablast=None, template_type=None, template_length=None, username='blast', password=None)`
- [x] `read(source)`
- [x] `write(records, destination, fmt='XML')`

### Bio.Blast.HSP

- [x] `__repr__(self)`
- [x] `__str__(self)`

### Bio.Blast.Hit

- [x] `__getitem__(self, key)`
- [x] `__repr__(self)`
- [x] `__str__(self)`

### Bio.Blast.Record

- [x] `__init__(self)`
- [x] `__repr__(self)`
- [x] `__str__(self)`
- [x] `__getitem__(self, key)`
- [x] `keys(self)`
- [x] `__contains__(self, key)`
- [x] `index(self, key)`

### Bio.Blast.Records

- [x] `__init__(self, source)`
- [x] `__enter__(self)`
- [x] `__exit__(self, exc_type, exc_value, exc_traceback)`
- [x] `__iter__(self)`
- [x] `__next__(self)`
- [x] `__getitem__(self, index)`
- [x] `__repr__(self)`
- [x] `__str__(self)`

### Bio.Blast.NotXMLError

- [x] `__init__(self, message)`
- [x] `__str__(self)`

### Bio.Blast.CorruptedXMLError

- [x] `__init__(self, message)`
- [x] `__str__(self)`
