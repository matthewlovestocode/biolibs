## Bio.bgzf

- [x] `BgzfBlocks(handle)`
- [x] `make_virtual_offset(block_start_offset, within_block_offset)`
- [x] `open(filename, mode='rb')`
- [x] `split_virtual_offset(virtual_offset)`

### Bio.bgzf.BgzfReader

- [x] `__init__(self, filename=None, mode='r', fileobj=None, max_cache=100)`
- [x] `tell(self)`
- [x] `seek(self, virtual_offset)`
- [x] `read(self, size=-1)`
- [x] `readline(self)`
- [x] `__next__(self)`
- [x] `__iter__(self)`
- [x] `close(self)`
- [x] `seekable(self)`
- [x] `isatty(self)`
- [x] `fileno(self)`
- [x] `__enter__(self)`
- [x] `__exit__(self, type, value, traceback)`

### Bio.bgzf.BgzfWriter

- [x] `__init__(self, filename=None, mode='w', fileobj=None, compresslevel=6)`
- [x] `write(self, data)`
- [x] `flush(self)`
- [x] `close(self)`
- [x] `tell(self)`
- [x] `seekable(self)`
- [x] `isatty(self)`
- [x] `fileno(self)`
- [x] `__enter__(self)`
- [x] `__exit__(self, type, value, traceback)`
