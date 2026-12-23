## pydna.recombinase


### pydna.recombinase.Recombinase

- [x] `__init__(self, site1: str, site2: str, site1_name: str = 'site1', site2_name: str = 'site2', name: str = '')`
- [x] `__repr__(self) -> str`
- [x] `annotate(self, seq: pydna.dseqrecord.Dseqrecord) -> pydna.dseqrecord.Dseqrecord`
- [x] `find(self, seq: pydna.dseqrecord.Dseqrecord) -> dict[str, list[Bio.SeqFeature.SimpleLocation]]`
- [x] `get_reverse_recombinase(self, site12_name: str = 'site12', site21_name: str = 'site21') -> 'Recombinase'`
- [x] `overlap(self, seqx: pydna.dseqrecord.Dseqrecord, seqy: pydna.dseqrecord.Dseqrecord, limit: None = None) -> list[typing.Tuple[int, int, int]]`
- [x] `to_opencloning_model(self) -> list[opencloning_linkml.datamodel._models.Recombinase]`

### pydna.recombinase.RecombinaseCollection

- [x] `__init__(self, recombinases: list[pydna.recombinase.Recombinase])`
- [x] `annotate(self, seq: pydna.dseqrecord.Dseqrecord) -> pydna.dseqrecord.Dseqrecord`
- [x] `find(self, seq: pydna.dseqrecord.Dseqrecord) -> dict[str, list[Bio.SeqFeature.SimpleLocation]]`
- [x] `overlap(self, seqx: pydna.dseqrecord.Dseqrecord, seqy: pydna.dseqrecord.Dseqrecord, limit: None = None) -> list[typing.Tuple[int, int, int]]`
- [x] `to_opencloning_model(self) -> list[opencloning_linkml.datamodel._models.Recombinase]`
