namespace IsklyucheniyaNet9
{
    public static class MathOperations
    {
        public static double SafeDivide(double a, double b)
        {
            try
            {
                if (b == 0)
                    throw new DivideByZeroException("Деление на ноль невозможно.");

                double result = a / b;
                Console.WriteLine($"Результат деления {a} / {b} = {result}");
                return result;
            }
            catch (DivideByZeroException ex)
            {
                Console.WriteLine($"Ошибка деления: {ex.Message}");
                return double.NaN;
            }
            finally
            {
                Console.WriteLine("Операция деления завершена");
                Console.WriteLine();
            }
        }
    }

    public static class AccountProcessor
    {
        public static void ProcessTransaction(int status, int amount)
        {
            try
            {
                if (amount < 0)
                    throw new ArgumentOutOfRangeException(
                        nameof(amount), amount, "Сумма транзакции не может быть отрицательной.");

                if (status != 0)
                    throw new InvalidOperationException(
                        $"Транзакция не может быть выполнена. Код статуса: {status}");

                Console.WriteLine($"Транзакция успешно обработана. Сумма: {amount}");
            }
            catch (ArgumentOutOfRangeException ex) when (amount < -1000)
            {
                Console.WriteLine("Критически недопустимая сумма!");
                Console.WriteLine(ex.Message);
            }
            catch (ArgumentOutOfRangeException ex)
            {
                Console.WriteLine($"Ошибка диапазона аргумента: {ex.Message}");
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Непредвиденная ошибка: {ex.Message}");
            }

            Console.WriteLine();
        }
    }

    public static class UserRegistration
    {
        public static void RegisterUser(string? name, int age)
        {
            if (name == null || name.Length < 2)
                throw new ArgumentException("Длина имени меньше 2 символов", nameof(name));

            if (age < 18)
                throw new ArgumentOutOfRangeException(
                    nameof(age), age, "Возраст пользователя должен быть не меньше 18 лет.");

            Console.WriteLine($"Пользователь {name} успешно зарегистрирован. Возраст: {age}");
        }
    }

    internal class Program
    {
        private static void Main()
        {
            Console.OutputEncoding = System.Text.Encoding.UTF8;

            Console.WriteLine("========================================");
            Console.WriteLine("ЗАДАНИЕ 1. SAFE DIVIDE");
            Console.WriteLine("========================================");

            MathOperations.SafeDivide(10, 2);

            MathOperations.SafeDivide(5, 0);

            Console.WriteLine("========================================");
            Console.WriteLine("ЗАДАНИЕ 2. PROCESS TRANSACTION");
            Console.WriteLine("========================================");

            AccountProcessor.ProcessTransaction(0, 500);

            AccountProcessor.ProcessTransaction(0, -50);

            AccountProcessor.ProcessTransaction(0, -1500);

            AccountProcessor.ProcessTransaction(1, 200);

            Console.WriteLine("========================================");
            Console.WriteLine("ЗАДАНИЕ 3. REGISTER USER И THROW");
            Console.WriteLine("========================================");

            TryRegisterUser("Alex", 20);

            TryRegisterUser("A", 25);

            TryRegisterUser("Ivan", 16);

            Console.WriteLine("Работа программы завершена.");
        }

        private static void TryRegisterUser(string? name, int age)
        {
            try
            {
                try
                {
                    UserRegistration.RegisterUser(name, age);
                }
                catch (ArgumentException ex)
                {
                    Console.WriteLine($"[Локальный лог]: {ex.Message}");
                    throw;
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine("[Глобальный лог]:");
                Console.WriteLine(ex.StackTrace ?? "StackTrace отсутствует.");
            }

            Console.WriteLine();
        }
    }
}
