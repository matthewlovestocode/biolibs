## Bio.Cluster

- [x] `clustercentroids(data, mask=None, clusterid=None, method='a', transpose=False)`
- [x] `clusterdistance(data, mask=None, weight=None, index1=None, index2=None, method='a', dist='e', transpose=False)`
- [x] `distancematrix(data, mask=None, weight=None, transpose=False, dist='e')`
- [x] `kcluster(data, nclusters=2, mask=None, weight=None, transpose=False, npass=1, method='a', dist='e', initialid=None)`
- [x] `kmedoids(distance, nclusters=2, npass=1, initialid=None)`
- [x] `pca(data)`
- [x] `read(handle)`
- [x] `somcluster(data, mask=None, weight=None, transpose=False, nxgrid=2, nygrid=1, inittau=0.02, niter=1, dist='e')`
- [x] `treecluster(data, mask=None, weight=None, transpose=False, method='m', dist='e', distancematrix=None)`

### Bio.Cluster.Node

- [-] `__eq__(self, value, /)`
- [-] `__ge__(self, value, /)`
- [-] `__gt__(self, value, /)`
- [-] `__hash__(self, /)`
- [x] `__init__(self, /, *args, **kwargs)`
- [-] `__le__(self, value, /)`
- [-] `__lt__(self, value, /)`
- [x] `__repr__(self, /)`
- [-] `__str__(self, /)`

### Bio.Cluster.Tree

- [-] `__eq__(self, value, /)`
- [-] `__ge__(self, value, /)`
- [x] `__getitem__(self, key, /)`
- [-] `__gt__(self, value, /)`
- [-] `__hash__(self, /)`
- [x] `__init__(self, /, *args, **kwargs)`
- [-] `__le__(self, value, /)`
- [x] `__len__(self, /)`
- [-] `__lt__(self, value, /)`
- [-] `__repr__(self, /)`
- [x] `__str__(self, /)`
- [x] `cut(self, nclusters=None)`
- [x] `scale(self, /)`
- [x] `sort(self, order=None)`

### Bio.Cluster.Record

- [x] `__init__(self, handle=None)`
- [x] `treecluster(self, transpose=False, method='m', dist='e')`
- [x] `kcluster(self, nclusters=2, transpose=False, npass=1, method='a', dist='e', initialid=None)`
- [x] `somcluster(self, transpose=False, nxgrid=2, nygrid=1, inittau=0.02, niter=1, dist='e')`
- [x] `clustercentroids(self, clusterid=None, method='a', transpose=False)`
- [x] `clusterdistance(self, index1=0, index2=0, method='a', dist='e', transpose=False)`
- [x] `distancematrix(self, transpose=False, dist='e')`
- [x] `save(self, jobname, geneclusters=None, expclusters=None)`
