#!/usr/bin/env python3
"""Append a reply message into a GreenMail IMAP INBOX via APPEND."""
import imaplib
import sys
import time

host, port, user, password = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4]
raw_path = sys.argv[5]

with open(raw_path, "rb") as f:
    raw = f.read()

client = imaplib.IMAP4(host, port)
client.login(user, password)
client.append("INBOX", "", imaplib.Time2Internaldate(time.localtime()), raw)
client.logout()
print("appended", len(raw), "bytes to INBOX")
