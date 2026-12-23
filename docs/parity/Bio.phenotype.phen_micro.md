## Bio.phenotype.phen_micro

- [x] `CsvIterator(handle)`
- [x] `JsonIterator(handle)`

### Bio.phenotype.phen_micro.PlateRecord

- [x] `__init__(self, plateid, wells=None)`
- [x] `__getitem__(self, index)`
- [x] `__iter__(self)`
- [x] `__contains__(self, wellid)`
- [x] `__eq__(self, other)`
- [x] `get_row(self, row)`
- [x] `get_column(self, column)`
- [x] `subtract_control(self, control='A01', wells=None)`
- [x] `__repr__(self)`
- [x] `__str__(self)`
- [x] `__setitem__(self, key, value)`
- [x] `__delitem__(self, key)`
- [x] `__len__(self)`
- [x] `__add__(self, plate)`
- [x] `__sub__(self, plate)`

### Bio.phenotype.phen_micro.WellRecord

- [x] `__init__(self, wellid, plate=None, signals=None)`
- [x] `__getitem__(self, time)`
- [x] `__iter__(self)`
- [x] `__eq__(self, other)`
- [x] `__repr__(self)`
- [x] `__str__(self)`
- [x] `get_raw(self)`
- [x] `get_times(self)`
- [x] `get_signals(self)`
- [x] `fit(self, function=('gompertz', 'logistic', 'richards'))`
- [x] `__setitem__(self, time, signal)`
- [x] `__len__(self)`
- [x] `__add__(self, well)`
- [x] `__sub__(self, well)`

### Bio.phenotype.phen_micro.JsonWriter

- [x] `__init__(self, plates)`
- [x] `write(self, handle)`
