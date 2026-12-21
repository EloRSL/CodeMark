def read_number():
    text = input().strip()
    return int(text)


def get_absolute(number):
    if number < 0:
        return -number
    return number


def get_digits(number):
    digits = []
    remaining = get_absolute(number)

    if remaining == 0:
        digits.append(0)
        return digits

    while remaining > 0:
        digit = remaining % 10
        digits.append(digit)
        remaining = remaining // 10

    digits.reverse()
    return digits


def sum_digits(digits):
    total = 0

    for digit in digits:
        total += digit

    return total


def calculate(number):
    digits = get_digits(number)
    result = sum_digits(digits)
    return result


def main():
    number = read_number()
    result = calculate(number)
    print(result)


if __name__ == "__main__":
    main()