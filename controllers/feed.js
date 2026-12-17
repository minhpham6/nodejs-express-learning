exports.getPosts = (req, res) => {
    res.status(200).json({
        posts: [
            {
                title: 'Post 1',
                content: 'This is a post 1',
            }
        ]
    });
};

exports.createPost = (req, res) => {
    const title = req.body.title;
    const content = req.body.content;
    res.status(201).json({
        message: 'Post created',
        post: {
            id: Date.now().toString(),
            title: title,
            content: content
        }
    });
};