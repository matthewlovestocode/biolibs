## Bio.codonalign.codonseq

- [x] `cal_dn_ds(codon_seq1, codon_seq2, method='NG86', codon_table=None, k=1, cfreq=None)`

### Bio.codonalign.codonseq.CodonSeq

- [x] `__init__(self, data='', gap_char='-', rf_table=None)`
- [x] `get_codon(self, index)`
- [x] `get_codon_num(self)`
- [x] `translate(self, codon_table=None, stop_symbol='*', rf_table=None, ungap_seq=True)`
- [x] `toSeq(self)`
- [x] `get_full_rf_table(self)`
- [x] `full_translate(self, codon_table=None, stop_symbol='*')`
- [x] `ungap(self, gap='-')`
- [x] `from_seq(seq, rf_table=None)`
