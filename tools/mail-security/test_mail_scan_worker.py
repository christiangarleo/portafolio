import hashlib, unittest, subprocess
from mail_scan_worker import verdict, self_test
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
    def test_self_test_cases(self):
        calls=[]
        def scan(data):
            calls.append(data)
            return 1 if b"EICAR-STANDARD-ANTIVIRUS" in data else 0
        self_test(scan)
        self.assertEqual(len(calls),2)
        self.assertEqual(len(calls[1]),68)
    def test_self_test_fails_closed(self):
        with self.assertRaises(RuntimeError):
            self_test(lambda _:0)
        with self.assertRaises(RuntimeError):
            self_test(lambda _:2)
if __name__=="__main__":
    unittest.main()
