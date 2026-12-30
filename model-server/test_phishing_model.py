from secondary_email_model import analyze_email

email = """
We detected unusual activity on your account.
Your account may be restricted unless you review
the security notification.
"""

result = analyze_email(email)

print("\nSECONDARY MODEL RESULT")
print("--------------------")
print("Verdict:", result["verdict"])
print("Confidence:", result["confidence"], "%")
print("All scores:", result["scores"])