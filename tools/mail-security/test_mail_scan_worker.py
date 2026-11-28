import hashlib, unittest, subprocess
from mail_scan_worker import verdict
class ScanTests(unittest.TestCase):
    def setUp(self):
        self.data=b"synthetic QA"
        self.row={"size":len(self.data),"sha":hashlib.sha256(self.data).hexdigest()}
    def test_exit_codes(self):
        for code,result in [(0,"clean"),(1,"infected"),(2,"error"),(99,"error")]:
            self.assertEqual(verdict(self.data,self.row,lambda _:code),result)
    def test_hash_mismatch(self):
        self.assertEqual(verdict(b"other",self.row,lambda _:0),"error")
    def test_unavailable(self):
        def fail(_): raise subprocess.TimeoutExpired("clamscan",90)
        self.assertEqual(verdict(self.data,self.row,fail),"error")
if __name__=="__main__":
    unittest.main()
