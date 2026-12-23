## pydna.gateway

- [x] `annotate_gateway_sites(seq: pydna.dseqrecord.Dseqrecord, greedy: bool) -> pydna.dseqrecord.Dseqrecord`
- [x] `create_recombinase_dict() -> dict[str, dict[str, pydna.recombinase.RecombinaseCollection]]`
- [x] `find_gateway_sites(seq: pydna.dseqrecord.Dseqrecord, greedy: bool) -> dict[str, list[Bio.SeqFeature.SimpleLocation]]`
- [x] `gateway_overlap(seqx: pydna.dseqrecord.Dseqrecord, seqy: pydna.dseqrecord.Dseqrecord, reaction: str, greedy: bool) -> list[tuple[int, int, int]]`

### pydna.gateway: tables

- [x] `recombinase_dict`
