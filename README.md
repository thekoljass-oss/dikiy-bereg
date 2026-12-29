# Дикий берег: как выложить в интернет бесплатно

Нужны аккаунты на github.com и render.com. Карта не требуется.

1. На GitHub нажмите New repository, назовите `dikiy-bereg`, выберите Public и нажмите Create repository.
2. Нажмите «uploading an existing file», перетащите туда все файлы из этой папки и нажмите Commit changes.
3. На Render войдите через GitHub, нажмите New, затем Web Service, и выберите репозиторий `dikiy-bereg`.
4. Проверьте поля: Language: Node, Build Command: `true`, Start Command: `node server.js`, Instance Type: Free, Region: Frankfurt.
5. Нажмите Deploy. Через пару минут вверху появится постоянный адрес вида `https://dikiy-bereg.onrender.com`.

Чтобы обновить игру, загрузите в репозиторий новые файлы: Render сам выложит новую версию по тому же адресу.
