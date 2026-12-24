import unittest
from collections import deque
from unittest.mock import patch
from shamir_mnemonic.wordlist import WORDLIST
import ikdrill as app


def path(start, end):
    queue = deque([(start,'')])
    seen = set()
    while queue:
        i, route = queue.popleft()
        if i == end:
            return route
        if i not in seen:
            seen.add(i)
            for j,k in enumerate(app.KEYS[:4]):
                queue.append((app.move(i,k),route+str(j)))
    raise ValueError(end)


def sequence(word):
    cursor = 0
    route = ''
    for depth,c in enumerate(word,1):
        end = app.ABC.index(c)
        route += path(cursor,end)+'8'
        cursor = end
        if app.match(word[:depth]) == word:
            return route+'4'
    raise ValueError(word)


class Tests(unittest.TestCase):
    def test_words(self):
        for w in WORDLIST:
            self.assertEqual(app.match(w[:4]),w)
            self.assertLessEqual(sequence(w).count('8'),4)

    def test_moves(self):
        for i in range(26):
            for j,key in enumerate(app.KEYS[:4]):
                dst = app.move(i,key)
                self.assertIn(dst,range(26))
                self.assertEqual(app.move(dst,app.KEYS[(j+2)%4]),i)

    @patch.object(app.time,'ticks_diff',lambda a,b:a-b,create=True)
    def test_controls(self):
        s = app.Drill()
        s.key('A',0)
        s.key('press',1)
        self.assertEqual(s.prefix,'a')
        s.key('X',2)
        self.assertEqual(s.prefix,'')
        s.key('A',3)
        self.assertEqual(s.index,0)
        s.key('Y',4)
        self.assertTrue(s.cancel)
        s.key('A',5)
        self.assertFalse(s.cancel)
        s.key('Y',6)
        s.key('Y',7)
        self.assertTrue(s.stopped)
        self.assertEqual(s.total,6)
        s.key('A',8)
        self.assertFalse(s.stopped)
        self.assertEqual(s.index,0)

    @patch.object(app.time,'ticks_diff',lambda a,b:a-b,create=True)
    def test_partial(self):
        for n in (1,32,33,37,65):
            s = app.Drill()
            s.key('A',0)
            t = 0
            for i,w in enumerate(app.PROMPTS[:n]):
                for k in sequence(w):
                    t += 200
                    s.key(app.KEYS[int(k)],t)
                if i==32:
                    split=t
            s.key('Y',t+1)
            s.key('Y',t+500)
            self.assertEqual((s.index,s.total,s.split),(n,t+1,split if n>=33 else 0))
            self.assertEqual(s.prefix,'')
            s.key('A',t+1000)
            self.assertEqual((s.index,s.total,s.split),(0,0,0))

    @patch.object(app.time,'ticks_diff',lambda a,b:a-b,create=True)
    def test_full(self):
        s = app.Drill()
        s.key('A',0)
        t = 0
        for i,w in enumerate(app.PROMPTS):
            for k in sequence(w):
                t += 200
                s.key(app.KEYS[int(k)],t)
            self.assertEqual(s.index,i+1)
            if i==32:
                self.assertEqual(s.split,t)
        self.assertEqual((s.total,s.errors),(t,0))
        print(s.actions,'steps including cursor movements')

if __name__ == '__main__':
    unittest.main()
