## Bio.SCOP

- [x] `cmp_sccs(sccs1, sccs2)`
- [x] `parse_domain(term)`

### Bio.SCOP.Scop

- [-] `__eq__(self, value, /)`
- [-] `__ge__(self, value, /)`
- [-] `__gt__(self, value, /)`
- [-] `__hash__(self, /)`
- [x] `__init__(self, cla_handle=None, des_handle=None, hie_handle=None, dir_path=None, db_handle=None, version=None)`
- [-] `__le__(self, value, /)`
- [-] `__lt__(self, value, /)`
- [-] `__repr__(self, /)`
- [-] `__str__(self, /)`
- [x] `getAscendentFromSQL(self, node, type)`
- [x] `getDescendentsFromSQL(self, node, type)`
- [x] `getDomainBySid(self, sid)`
- [x] `getDomainFromSQL(self, sunid=None, sid=None)`
- [x] `getDomains(self)`
- [x] `getNodeBySunid(self, sunid)`
- [x] `getRoot(self)`
- [x] `write_cla(self, handle)`
- [x] `write_cla_sql(self, handle)`
- [x] `write_des(self, handle)`
- [x] `write_des_sql(self, handle)`
- [x] `write_hie(self, handle)`
- [x] `write_hie_sql(self, handle)`

### Bio.SCOP.Node

- [-] `__eq__(self, value, /)`
- [-] `__ge__(self, value, /)`
- [-] `__gt__(self, value, /)`
- [-] `__hash__(self, /)`
- [x] `__init__(self, scop=None)`
- [-] `__le__(self, value, /)`
- [-] `__lt__(self, value, /)`
- [-] `__repr__(self, /)`
- [x] `__str__(self)`
- [x] `getAscendent(self, node_type)`
- [x] `getChildren(self)`
- [x] `getDescendents(self, node_type)`
- [x] `getParent(self)`
- [x] `toDesRecord(self)`
- [x] `toHieRecord(self)`

### Bio.SCOP.Domain

- [x] `__init__(self, scop=None)`
- [x] `__str__(self)`
- [x] `toDesRecord(self)`
- [x] `toClaRecord(self)`

### Bio.SCOP.Astral

- [-] `__eq__(self, value, /)`
- [-] `__ge__(self, value, /)`
- [-] `__gt__(self, value, /)`
- [-] `__hash__(self, /)`
- [x] `__init__(self, dir_path=None, version=None, scop=None, astral_file=None, db_handle=None)`
- [-] `__le__(self, value, /)`
- [-] `__lt__(self, value, /)`
- [-] `__repr__(self, /)`
- [-] `__str__(self, /)`
- [x] `domainsClusteredByEv(self, id)`
- [x] `domainsClusteredById(self, id)`
- [x] `getAstralDomainsFromFile(self, filename=None, file_handle=None)`
- [x] `getAstralDomainsFromSQL(self, column)`
- [x] `getSeq(self, domain)`
- [x] `getSeqBySid(self, domain)`
- [x] `hashedDomainsByEv(self, id)`
- [x] `hashedDomainsById(self, id)`
- [x] `isDomainInEv(self, dom, id)`
- [x] `isDomainInId(self, dom, id)`
- [x] `writeToSQL(self, db_handle)`
